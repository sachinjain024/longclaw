//! What a pane may learn of a drop or the clipboard, from AppKit (LC-309v 8),
//! and the text a program in one may put there (LC-309v 9).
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
    NSPasteboardTypeFileURL, NSPasteboardTypeHTML, NSPasteboardTypePNG, NSPasteboardTypeString,
    NSPasteboardTypeTIFF, NSPasteboardTypeURL,
};
use objc2_foundation::{NSData, NSDictionary, NSString, NSURL};
use tauri::Url;

use super::{
    Clipboard, ClipboardImage, FilePaths, UnreadablePath, MAX_IMAGE_SOURCE_BYTES, MAX_PATHS,
};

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
    on_drop: Box<dyn Fn(FilePaths) + Send + Sync>,
}

static DROP_HOOK: OnceLock<DropHook> = OnceLock::new();

/// Calls `on_drop` with the paths of each drop on `webview`, none for a drop
/// that is not of files, before the page hears of it. Once per process: the
/// app has one webview. False when there is nothing to wrap, and so no drop will
/// be heard of.
///
/// # Safety
///
/// `webview` is a live `WKWebView`, and this is the main thread.
#[must_use]
pub unsafe fn follow_drops(
    webview: *mut std::ffi::c_void,
    on_drop: impl Fn(FilePaths) + Send + Sync + 'static,
) -> bool {
    // SAFETY: the caller's.
    let Some(webview) = (unsafe { webview.cast::<AnyObject>().as_ref() }) else {
        return false;
    };
    let Some(method) = webview.class().instance_method(sel!(performDragOperation:)) else {
        return false;
    };
    // SAFETY: `NSDraggingDestination` gives the method this signature.
    let original = unsafe { std::mem::transmute::<Imp, Perform>(method.implementation()) };
    let hook = DropHook {
        original,
        on_drop: Box::new(on_drop),
    };
    if DROP_HOOK.set(hook).is_err() {
        return false;
    }
    // SAFETY: the same signature, and the original is set before it can run.
    unsafe { method.set_implementation(std::mem::transmute::<Perform, Imp>(perform_drop)) };
    true
}

unsafe extern "C-unwind" fn perform_drop(
    this: &AnyObject,
    selector: Sel,
    info: Option<&ProtocolObject<dyn NSDraggingInfo>>,
) -> Bool {
    let Some(hook) = DROP_HOOK.get() else {
        return Bool::NO;
    };
    let paths = info.map_or_else(
        || Ok(Vec::new()),
        |info| file_paths(&info.draggingPasteboard()),
    );
    (hook.on_drop)(paths);
    // SAFETY: the arguments AppKit called with.
    unsafe { (hook.original)(this, selector, info) }
}

/// The files on a pasteboard, by path, one past [`MAX_PATHS`] at most. All of
/// them or none: one left out would go unnoticed.
fn file_paths(pasteboard: &NSPasteboard) -> FilePaths {
    autoreleasepool(|_| {
        let Some(items) = pasteboard.pasteboardItems() else {
            return Ok(Vec::new());
        };
        items
            .iter()
            .take(MAX_PATHS + 1)
            .filter_map(|item| {
                // SAFETY: an AppKit constant.
                let url = item.stringForType(unsafe { NSPasteboardTypeFileURL })?;
                let url = NSURL::URLWithString(&url);
                Some(url.and_then(|url| file_path(&url)).ok_or(UnreadablePath))
            })
            .collect()
    })
}

fn file_path(url: &NSURL) -> Option<PathBuf> {
    if !url.isFileURL() {
        return None;
    }
    // Finder may name a file by its id rather than its path.
    let by_path = url.filePathURL();
    let path = by_path.as_deref().unwrap_or(url).path()?;
    Some(PathBuf::from(path.to_string())).filter(|path| path.is_absolute())
}

/// Whether the clipboard's text is only the web address of the image beside
/// it, which some apps add when an image is copied. `beside` is the address
/// macOS holds as a URL, and `html` the image's own markup.
fn is_image_address(text: &str, beside: Option<&str>, html: Option<&str>) -> bool {
    let Ok(address) = Url::parse(text.trim()) else {
        return false;
    };
    // Parsed, since one may be percent-encoded where the other is not.
    let same = |other: &str| Url::parse(other.trim()).is_ok_and(|other| other == address);
    matches!(address.scheme(), "http" | "https")
        && (beside.is_some_and(same) || html.and_then(lone_image).is_some_and(|src| same(&src)))
}

/// The address of the one `<img>` this HTML holds, if it shows nothing else.
/// Markup it cannot follow counts as something else.
fn lone_image(html: &str) -> Option<String> {
    let mut source = None;
    let mut rest = html;
    while let Some((before, tag)) = rest.split_once('<') {
        let (tag, after) = tag.split_once('>')?;
        if !before.trim().is_empty() {
            return None;
        }
        if tag
            .get(..4)
            .is_some_and(|name| name.eq_ignore_ascii_case("img "))
        {
            let (_, value) = tag.split_once(" src=")?;
            let quote = value.chars().next().filter(|c| matches!(c, '"' | '\''))?;
            let value = value[1..].split_once(quote)?.0;
            if source.replace(value.replace("&amp;", "&")).is_some() {
                return None;
            }
        }
        rest = after;
    }
    source.filter(|_| rest.trim().is_empty())
}

/// The clipboard, as a paste that carries no text of its own sees it. On the main
/// thread: WebKit reads the clipboard there too.
pub fn read_clipboard() -> Clipboard {
    read(&NSPasteboard::generalPasteboard())
}

fn read(pasteboard: &NSPasteboard) -> Clipboard {
    autoreleasepool(|_| {
        // Before text: a file copied in Finder carries its name as text too.
        let files = file_paths(pasteboard);
        if files != Ok(Vec::new()) {
            return Clipboard::Files(files);
        }
        // SAFETY: AppKit constants.
        let (text, url, html, png, tiff) = unsafe {
            (
                NSPasteboardTypeString,
                NSPasteboardTypeURL,
                NSPasteboardTypeHTML,
                NSPasteboardTypePNG,
                NSPasteboardTypeTIFF,
            )
        };
        let string = |kind| pasteboard.stringForType(kind).map(|held| held.to_string());
        if let Some(text) = string(text).filter(|text| !text.is_empty()) {
            if !is_image_address(&text, string(url).as_deref(), string(html).as_deref()) {
                return Clipboard::Nothing;
            }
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

/// Puts text on the clipboard, in place of all it held. On the main thread, as
/// a read is. False when macOS did not take it.
pub fn write_text(text: &str) -> bool {
    write(&NSPasteboard::generalPasteboard(), text)
}

fn write(pasteboard: &NSPasteboard, text: &str) -> bool {
    autoreleasepool(|_| {
        pasteboard.clearContents();
        // SAFETY: an AppKit constant.
        let kind = unsafe { NSPasteboardTypeString };
        pasteboard.setString_forType(&NSString::from_str(text), kind)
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
    use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

    use objc2::rc::Retained;
    use objc2::runtime::NSObject;
    use objc2::{define_class, msg_send, DefinedClass};
    use objc2_app_kit::{NSDeviceRGBColorSpace, NSPasteboardItem, NSPasteboardWriting};
    use objc2_foundation::NSArray;

    /// The app reads pasteboards on the main thread alone, and read from
    /// several at once they answer for each other.
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

    /// A pasteboard of the test's own: the person's is never touched.
    struct Private(
        Retained<NSPasteboard>,
        #[allow(dead_code)] MutexGuard<'static, ()>,
    );

    impl Private {
        fn new() -> Self {
            let turn = ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner);
            Self(NSPasteboard::pasteboardWithUniqueName(), turn)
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
            Clipboard::Files(Ok(vec![first.into(), second.into()]))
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
    fn a_programs_copy_replaces_all_the_clipboard_held() {
        let [_, text, png_kind, _] = kinds();
        let board = Private::new();
        board.hold(&[&[(text, &data("before")), (png_kind, &data("picture"))]]);
        let copied = "two\nlines, 日本 🐾\0end";
        assert!(write(&board.0, copied));
        assert_eq!(board.0.stringForType(text).unwrap().to_string(), copied);
        assert!(board.0.dataForType(png_kind).is_none());
    }

    #[test]
    fn a_pasteboard_is_read_one_file_past_the_limit_and_no_further() {
        let [file, ..] = kinds();
        let board = Private::new();
        let url = file_url("/tmp/a");
        let item: &[(&NSPasteboardType, &NSData)] = &[(file, &url)];
        board.hold(&vec![item; MAX_PATHS + 50]);
        assert_eq!(file_paths(&board.0).unwrap().len(), MAX_PATHS + 1);
    }

    #[test]
    fn a_file_without_a_path_refuses_the_ones_beside_it() {
        let [file, ..] = kinds();
        let board = Private::new();
        // A name that is not UTF-8, and an address that is not a file's.
        for unreadable in ["file:///tmp/a%FFb", "https://example.com/a"] {
            board.hold(&[&[(file, &file_url("/tmp/a"))], &[(file, &data(unreadable))]]);
            assert_eq!(file_paths(&board.0), Err(UnreadablePath), "{unreadable}");
            assert_eq!(read(&board.0), Clipboard::Files(Err(UnreadablePath)));
        }
    }

    #[test]
    fn an_image_comes_before_its_own_address_and_no_other_text() {
        let [_, text, png_kind, _] = kinds();
        // SAFETY: AppKit constants.
        let (url, html) = unsafe { (NSPasteboardTypeURL, NSPasteboardTypeHTML) };
        let picture = data([PNG_SIGNATURE, b"rest"].concat());
        let image = Clipboard::Image(ClipboardImage(picture.to_vec()));
        let board = Private::new();
        let address = "https://example.com/a%20b/%C3%A9.png?x=1&y=2";
        let shown = "https://example.com/a%20b/é.png?x=1&y=2";
        let lone = "<meta charset='utf-8'><img alt=\"é\" src=\"https://example.com/a%20b/%C3%A9.png?x=1&amp;y=2\"/>";

        let read_with = |words: &str, beside: Option<(&NSPasteboardType, &str)>| {
            let words = data(words);
            let beside = beside.map(|(kind, held)| (kind, data(held)));
            let mut item = vec![(text, &*words), (png_kind, &*picture)];
            item.extend(beside.iter().map(|(kind, held)| (*kind, &**held)));
            read(&board.hold(&[&item]).0)
        };
        assert_eq!(read_with(shown, Some((url, address))), image);
        assert_eq!(read_with(address, Some((html, lone))), image);

        let captioned = format!("{lone}<p>A caption</p>");
        let two = format!("{lone}{lone}");
        for (words, beside) in [
            // Nothing ties the address to the image.
            (address, None),
            (address, Some((url, "https://example.com/other.png"))),
            (address, Some((html, captioned.as_str()))),
            (address, Some((html, two.as_str()))),
            (address, Some((html, "<img src="))),
            // Real text, with an address in it or without.
            (
                "See https://example.com/a",
                Some((url, "https://example.com/a")),
            ),
            ("a cell", Some((html, lone))),
        ] {
            assert_eq!(read_with(words, beside), Clipboard::Nothing, "{words}");
        }
        // A link copied with no image.
        let link = data(address);
        board.hold(&[&[(text, &link), (url, &link)]]);
        assert_eq!(read(&board.0), Clipboard::Nothing);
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
        let followed = unsafe {
            follow_drops(Retained::as_ptr(&view).cast_mut().cast(), move |paths| {
                noted.lock().unwrap().push(paths);
            })
        };
        assert!(followed);
        // SAFETY: null, and an object without the method, are turned away.
        unsafe {
            assert!(!follow_drops(std::ptr::null_mut(), |_| ()));
            let other = Retained::as_ptr(&drag).cast_mut().cast();
            assert!(!follow_drops(other, |_| ()));
        }
        let drop_it = || -> bool { unsafe { msg_send![&*view, performDragOperation: &*drag] } };

        board.hold(&[&[(file, &file_url("/tmp/a b"))]]);
        assert!(drop_it());
        // A ticket's drag.
        board.hold(&[&[(text, &data("LC-1"))]]);
        assert!(drop_it());

        assert_eq!(
            *heard.lock().unwrap(),
            [Ok(vec![PathBuf::from("/tmp/a b")]), Ok(vec![])]
        );
        assert_eq!(view.ivars().lock().unwrap().len(), 2);
    }
}
