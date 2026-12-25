//! What a pane may learn of a drop or the clipboard, from AppKit (LC-309v 8).
//!
//! WebKit shows a page a dropped file's name and bytes, never its path. The
//! window's own file-drop handler would answer with paths, but it takes every
//! drag from the page, tickets included (LC-60), so it stays off. Instead the
//! webview's `performDragOperation:` is wrapped: the paths of a file drop are
//! noted, then WebKit delivers the drop to the page as it always did. The drag
//! pasteboard is read in that call only, since between drops it holds whatever
//! was last dragged anywhere on the Mac.

use std::path::PathBuf;
use std::sync::OnceLock;

use objc2::rc::autoreleasepool;
use objc2::runtime::{AnyObject, Bool, Imp, ProtocolObject, Sel};
use objc2::{sel, AnyThread};
use objc2_app_kit::{
    NSBitmapImageFileType, NSBitmapImageRep, NSDraggingInfo, NSPasteboard, NSPasteboardType,
    NSPasteboardTypeFileURL, NSPasteboardTypePNG, NSPasteboardTypeString, NSPasteboardTypeTIFF,
};
use objc2_foundation::{NSData, NSDictionary, NSURL};

use super::{Clipboard, ClipboardImage, MAX_IMAGE_SOURCE_BYTES, MAX_PATHS};

/// The most pixels an image is decoded at, about eight 4K screens.
const MAX_PIXELS: isize = 64_000_000;

const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";

type Perform = unsafe extern "C-unwind" fn(
    &AnyObject,
    Sel,
    Option<&ProtocolObject<dyn NSDraggingInfo>>,
) -> Bool;

struct DropHook {
    original: Perform,
    on_drop: Box<dyn Fn(Vec<PathBuf>) + Send + Sync>,
}

static DROP_HOOK: OnceLock<DropHook> = OnceLock::new();

/// Calls `on_drop` with the paths of each drop on `webview`, none for a drop
/// that is not of files, before the page hears of it. Once per process: the
/// app has one webview.
///
/// # Safety
///
/// `webview` is a live `WKWebView`, and this is the main thread.
pub unsafe fn follow_drops(
    webview: *mut std::ffi::c_void,
    on_drop: impl Fn(Vec<PathBuf>) + Send + Sync + 'static,
) {
    // SAFETY: the caller's.
    let Some(webview) = (unsafe { webview.cast::<AnyObject>().as_ref() }) else {
        return;
    };
    let Some(method) = webview.class().instance_method(sel!(performDragOperation:)) else {
        return;
    };
    // SAFETY: `NSDraggingDestination` gives the method this signature.
    let original = unsafe { std::mem::transmute::<Imp, Perform>(method.implementation()) };
    let hook = DropHook {
        original,
        on_drop: Box::new(on_drop),
    };
    if DROP_HOOK.set(hook).is_err() {
        return;
    }
    // SAFETY: the same signature, and the original is set before it can run.
    unsafe { method.set_implementation(std::mem::transmute::<Perform, Imp>(perform_drop)) };
}

unsafe extern "C-unwind" fn perform_drop(
    this: &AnyObject,
    selector: Sel,
    info: Option<&ProtocolObject<dyn NSDraggingInfo>>,
) -> Bool {
    let Some(hook) = DROP_HOOK.get() else {
        return Bool::NO;
    };
    let paths = info.map_or_else(Vec::new, |info| file_paths(&info.draggingPasteboard()));
    (hook.on_drop)(paths);
    // SAFETY: the arguments AppKit called with.
    unsafe { (hook.original)(this, selector, info) }
}

/// The files on a pasteboard, by path, one past [`MAX_PATHS`] at most.
fn file_paths(pasteboard: &NSPasteboard) -> Vec<PathBuf> {
    autoreleasepool(|_| {
        let Some(items) = pasteboard.pasteboardItems() else {
            return Vec::new();
        };
        items
            .iter()
            .take(MAX_PATHS + 1)
            .filter_map(|item| {
                // SAFETY: an AppKit constant.
                let url = item.stringForType(unsafe { NSPasteboardTypeFileURL })?;
                let url = NSURL::URLWithString(&url).filter(|url| url.isFileURL())?;
                // Finder may name a file by its id rather than its path.
                let url = url.filePathURL().unwrap_or(url);
                Some(PathBuf::from(url.path()?.to_string()))
            })
            .filter(|path| path.is_absolute())
            .collect()
    })
}

/// The clipboard, as a paste that carries no text sees it. On the main thread:
/// WebKit reads the clipboard there too.
pub fn read_clipboard() -> Clipboard {
    read(&NSPasteboard::generalPasteboard())
}

fn read(pasteboard: &NSPasteboard) -> Clipboard {
    autoreleasepool(|_| {
        // Before text: a file copied in Finder carries its name as text too.
        let files = file_paths(pasteboard);
        if !files.is_empty() {
            return Clipboard::Files(files);
        }
        // SAFETY: AppKit constants.
        let (text, png, tiff) = unsafe {
            (
                NSPasteboardTypeString,
                NSPasteboardTypePNG,
                NSPasteboardTypeTIFF,
            )
        };
        if pasteboard
            .stringForType(text)
            .is_some_and(|text| text.length() > 0)
        {
            return Clipboard::Nothing;
        }
        let data = |kind: &NSPasteboardType| pasteboard.dataForType(kind);
        let Some(image) = data(png).or_else(|| data(tiff)) else {
            return Clipboard::Nothing;
        };
        if image.length() > MAX_IMAGE_SOURCE_BYTES {
            return Clipboard::TooLarge;
        }
        Clipboard::Image(ClipboardImage(image.to_vec()))
    })
}

/// The image as a PNG, which every agent reads. Off the main thread: a
/// screenshot can take a moment to encode. `None` for bytes that are not an
/// image, or one of too many pixels.
pub fn png(image: ClipboardImage) -> Option<Vec<u8>> {
    if image.0.starts_with(PNG_SIGNATURE) {
        return Some(image.0);
    }
    autoreleasepool(|_| {
        let data = NSData::with_bytes(&image.0);
        let bitmap = NSBitmapImageRep::initWithData(NSBitmapImageRep::alloc(), &data)?;
        if bitmap.pixelsWide().checked_mul(bitmap.pixelsHigh())? > MAX_PIXELS {
            return None;
        }
        // SAFETY: no property is given.
        let png = unsafe {
            bitmap.representationUsingType_properties(
                NSBitmapImageFileType::PNG,
                &NSDictionary::new(),
            )
        }?;
        Some(png.to_vec())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    use objc2::rc::Retained;
    use objc2::runtime::NSObject;
    use objc2::{define_class, msg_send, DefinedClass};
    use objc2_app_kit::{NSDeviceRGBColorSpace, NSPasteboardItem, NSPasteboardWriting};
    use objc2_foundation::{NSArray, NSString};

    /// A pasteboard of the test's own: the person's is never touched.
    struct Private(Retained<NSPasteboard>);

    impl Private {
        fn new() -> Self {
            Self(NSPasteboard::pasteboardWithUniqueName())
        }

        /// Puts one item per list on it, each of its flavours by type.
        fn hold(&self, items: &[&[(&NSPasteboardType, &NSData)]]) -> &Self {
            self.0.clearContents();
            let items: Vec<_> = items
                .iter()
                .map(|flavours| {
                    let item = NSPasteboardItem::new();
                    for (kind, data) in *flavours {
                        assert!(item.setData_forType(data, kind));
                    }
                    ProtocolObject::<dyn NSPasteboardWriting>::from_retained(item)
                })
                .collect();
            assert!(self.0.writeObjects(&NSArray::from_retained_slice(&items)));
            self
        }
    }

    impl Drop for Private {
        fn drop(&mut self) {
            // SAFETY: made by this test, and not used again.
            let _: () = unsafe { msg_send![&*self.0, releaseGlobally] };
        }
    }

    fn data(bytes: impl AsRef<[u8]>) -> Retained<NSData> {
        NSData::with_bytes(bytes.as_ref())
    }

    fn file_url(path: &str) -> Retained<NSData> {
        let url = NSURL::fileURLWithPath(&NSString::from_str(path));
        data(url.absoluteString().unwrap().to_string())
    }

    fn kinds() -> [&'static NSPasteboardType; 4] {
        // SAFETY: AppKit constants.
        unsafe {
            [
                NSPasteboardTypeFileURL,
                NSPasteboardTypeString,
                NSPasteboardTypePNG,
                NSPasteboardTypeTIFF,
            ]
        }
    }

    /// A 2×2 image, as macOS puts a screenshot on the clipboard.
    fn tiff() -> Retained<NSData> {
        // SAFETY: null planes ask AppKit to allocate them.
        let bitmap = unsafe {
            NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
                NSBitmapImageRep::alloc(),
                std::ptr::null_mut(),
                2, 2, 8, 4, true, false,
                NSDeviceRGBColorSpace,
                0, 0,
            )
        }
        .unwrap();
        bitmap.TIFFRepresentation().unwrap()
    }

    #[test]
    fn text_is_left_to_the_page_and_files_come_before_their_names() {
        let [file, text, png_kind, tiff_kind] = kinds();
        let board = Private::new();
        let picture = data([PNG_SIGNATURE, b"rest"].concat());

        assert_eq!(read(&board.hold(&[]).0), Clipboard::Nothing);
        // A spreadsheet copies its cells as text and as a picture of them.
        board.hold(&[&[(text, &data("cells")), (png_kind, &picture)]]);
        assert_eq!(read(&board.0), Clipboard::Nothing);
        // Finder.
        let (first, second) = ("/tmp/a b\n$(x).png", "/tmp/日本");
        board.hold(&[
            &[(file, &file_url(first)), (text, &data("a b.png"))],
            &[(file, &file_url(second))],
        ]);
        assert_eq!(
            read(&board.0),
            Clipboard::Files(vec![first.into(), second.into()])
        );
        // An image alone, as it is when it is a PNG and encoded when it is not.
        board.hold(&[&[(tiff_kind, &tiff()), (png_kind, &picture)]]);
        let Clipboard::Image(image) = read(&board.0) else {
            panic!("no image");
        };
        assert_eq!(png(image).unwrap(), picture.to_vec());
        board.hold(&[&[(tiff_kind, &tiff())]]);
        let Clipboard::Image(image) = read(&board.0) else {
            panic!("no image");
        };
        assert!(png(image).unwrap().starts_with(PNG_SIGNATURE));
        assert_eq!(png(ClipboardImage(b"not an image".to_vec())), None);
    }

    #[test]
    fn a_pasteboard_is_read_one_file_past_the_limit_and_no_further() {
        let [file, ..] = kinds();
        let board = Private::new();
        let url = file_url("/tmp/a");
        let item: &[(&NSPasteboardType, &NSData)] = &[(file, &url)];
        board.hold(&vec![item; MAX_PATHS + 50]);
        assert_eq!(file_paths(&board.0).len(), MAX_PATHS + 1);
    }

    #[test]
    fn a_web_address_is_not_a_file() {
        let [file, ..] = kinds();
        let board = Private::new();
        board.hold(&[&[(file, &data("https://example.com/a"))]]);
        assert_eq!(file_paths(&board.0), Vec::<PathBuf>::new());
    }

    define_class!(
        /// Stands in for the webview: what it was called with after the hook.
        #[unsafe(super(NSObject))]
        #[ivars = Mutex<Vec<String>>]
        struct FakeWebview;

        impl FakeWebview {
            #[unsafe(method(performDragOperation:))]
            fn perform(&self, _info: &AnyObject) -> Bool {
                self.ivars().lock().unwrap().push("page".into());
                Bool::YES
            }
        }
    );

    define_class!(
        #[unsafe(super(NSObject))]
        #[ivars = Retained<NSPasteboard>]
        struct FakeDrag;

        impl FakeDrag {
            #[unsafe(method_id(draggingPasteboard))]
            fn pasteboard(&self) -> Retained<NSPasteboard> {
                self.ivars().clone()
            }
        }
    );

    #[test]
    fn a_drop_is_noted_and_still_reaches_the_page() {
        let [file, text, ..] = kinds();
        let board = Private::new();
        let view = FakeWebview::alloc().set_ivars(Mutex::default());
        // SAFETY: `NSObject`'s own initialiser.
        let view: Retained<FakeWebview> = unsafe { msg_send![super(view), init] };
        let drag = FakeDrag::alloc().set_ivars(board.0.clone());
        // SAFETY: as above.
        let drag: Retained<FakeDrag> = unsafe { msg_send![super(drag), init] };
        let heard = Arc::new(Mutex::new(Vec::new()));
        let noted = heard.clone();
        // SAFETY: a live object with the method the hook wraps.
        unsafe {
            follow_drops(Retained::as_ptr(&view).cast_mut().cast(), move |paths| {
                noted.lock().unwrap().push(paths);
            });
        }
        let drop_it = || -> bool { unsafe { msg_send![&*view, performDragOperation: &*drag] } };

        board.hold(&[&[(file, &file_url("/tmp/a b"))]]);
        assert!(drop_it());
        // A ticket's drag.
        board.hold(&[&[(text, &data("LC-1"))]]);
        assert!(drop_it());

        assert_eq!(
            *heard.lock().unwrap(),
            [vec![PathBuf::from("/tmp/a b")], vec![]]
        );
        assert_eq!(view.ivars().lock().unwrap().len(), 2);
    }
}
