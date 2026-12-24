//! Repaint by snapshot (LC-291a, spec § The host).
//!
//! A client that attaches to a terminal already running gets the screen as it
//! stands, written as escape sequences a fresh terminal can replay: the main
//! screen with the last N lines of scrollback, then the alternate screen when
//! one is up, then the cursor, the pen and the modes. Raw byte replay is
//! rejected by the spec because saved bytes that start after a switch to the
//! alternate screen draw garbage; a snapshot is rendered from the model, so it
//! has no such starting point.
//!
//! The test of this module is the round trip: feed bytes to one model, replay
//! its snapshot into a fresh one of the same size, and compare the two cell by
//! cell. What the round trip does not carry is listed in [`snapshot`].

use std::fmt::Write as _;

use alacritty_terminal::event::EventListener;
use alacritty_terminal::grid::{Dimensions, Grid};
use alacritty_terminal::index::{Column, Line};
use alacritty_terminal::term::cell::{Cell, Flags};
use alacritty_terminal::term::{Term, TermMode};
use alacritty_terminal::vte::ansi::{Color, CursorShape, CursorStyle, NamedColor};

use crate::protocol::Size;

/// The cursor a host's model has until a program sets one (LC-309v). No
/// request names a hollow block, so the shape says the cursor is still the
/// pane's, even after mode 12 has changed its blinking, which every curses
/// program does as it exits. A snapshot says "the default" for it rather than
/// naming it, and the pane draws its own.
pub const DEFAULT_CURSOR: CursorStyle = CursorStyle {
    shape: CursorShape::HollowBlock,
    blinking: true,
};

/// A host's size is the model's: the screen is all of it, with no history
/// counted, as a new terminal's is.
impl Dimensions for Size {
    fn total_lines(&self) -> usize {
        self.screen_lines()
    }

    fn screen_lines(&self) -> usize {
        usize::from(self.rows)
    }

    fn columns(&self) -> usize {
        usize::from(self.cols)
    }
}

/// [`snapshot`], carrying as much of the `scrollback` as fits in `limit`
/// bytes: the history is halved until it does. The screen itself is always
/// carried, so the result can exceed `limit` only when the screen alone does.
pub fn snapshot_within<T: EventListener>(
    term: &mut Term<T>,
    scrollback: usize,
    limit: usize,
) -> Vec<u8> {
    let mut lines = scrollback;
    loop {
        let bytes = snapshot(term, lines);
        if bytes.len() <= limit || lines == 0 {
            return bytes;
        }
        lines /= 2;
    }
}

/// The flags that change how a cell is drawn, as SGR carries them. Wide-char
/// bookkeeping and `WRAPLINE` are layout, reproduced by writing the text.
const DRAWN: Flags = Flags::BOLD
    .union(Flags::DIM)
    .union(Flags::ITALIC)
    .union(Flags::UNDERLINE)
    .union(Flags::DOUBLE_UNDERLINE)
    .union(Flags::UNDERCURL)
    .union(Flags::DOTTED_UNDERLINE)
    .union(Flags::DASHED_UNDERLINE)
    .union(Flags::INVERSE)
    .union(Flags::HIDDEN)
    .union(Flags::STRIKEOUT);

/// Render `term` as the bytes that repaint it on a fresh terminal of the same
/// size, carrying at most `scrollback` lines of history.
///
/// Carried: every visible cell's character, zero-width marks, colours and
/// drawn flags; line wrapping; the scrollback; the alternate screen and the
/// main screen under it; the cursor's position, shape and visibility; the
/// pen; and the input modes a program sets (application cursor and keypad,
/// bracketed paste, mouse reporting, focus events, autowrap, insert).
///
/// Not carried, because the model keeps them private: the scroll region, tab
/// stops, the saved cursor, the charset, and a cursor waiting to wrap at the
/// right margin. A full-screen program redraws all of them on its next
/// resize, which the client sends on attach.
///
/// Takes `&mut` only to look at the main screen while the alternate screen is
/// up, and leaves the model as it found it.
pub fn snapshot<T: EventListener>(term: &mut Term<T>, scrollback: usize) -> Vec<u8> {
    let mut out = String::new();
    // A known start: no modes, the default pen, the main screen, nothing in it.
    out.push_str("\x1b[!p\x1b[?1049l\x1b[0m\x1b[H\x1b[2J\x1b[3J");

    let alt = term.mode().contains(TermMode::ALT_SCREEN);
    if alt {
        // The main screen sits in the model's private inactive grid while the
        // alternate one is up. `swap_alt` leaving the alternate screen is a
        // plain swap; swapping back resets the alternate grid and copies the
        // main cursor into it, so the alternate grid is put back by hand. The
        // main grid is untouched by the second swap except its saved cursor,
        // which already equals its cursor: nothing writes to the main screen
        // while the alternate one is up.
        let alt_grid = term.grid().clone();
        term.swap_alt();
        write_main(&mut out, term.grid(), scrollback);
        write_cursor(&mut out, term.grid());
        term.swap_alt();
        *term.grid_mut() = alt_grid;

        out.push_str("\x1b[0m\x1b[?1049h\x1b[H\x1b[2J");
        write_screen_absolute(&mut out, term.grid());
    } else {
        write_main(&mut out, term.grid(), scrollback);
    }
    write_cursor(&mut out, term.grid());
    write_modes(&mut out, term);
    out.into_bytes()
}

/// The main screen and its history, written as a stream from the top so that
/// the history scrolls into the replaying terminal's own scrollback.
fn write_main(out: &mut String, grid: &Grid<Cell>, scrollback: usize) {
    let history = grid.history_size().min(scrollback) as i32;
    let rows = grid.screen_lines() as i32;
    let mut pen = Pen::default();
    for line in -history..rows {
        let wrapped = write_row(out, grid, Line(line), &mut pen);
        if line + 1 < rows && !wrapped {
            // A line feed scrolls in a row painted with the current background,
            // so the pen is reset before it.
            out.push_str("\x1b[0m\r\n");
            pen = Pen::default();
        }
    }
    out.push_str("\x1b[0m");
}

/// A screen written row by row at absolute positions, which never scrolls.
fn write_screen_absolute(out: &mut String, grid: &Grid<Cell>) {
    for line in 0..grid.screen_lines() as i32 {
        let _ = write!(out, "\x1b[0m\x1b[{};1H", line + 1);
        write_row(out, grid, Line(line), &mut Pen::default());
    }
    out.push_str("\x1b[0m");
}

/// Write one row; returns whether it wraps into the next.
fn write_row(out: &mut String, grid: &Grid<Cell>, line: Line, pen: &mut Pen) -> bool {
    let row = &grid[line];
    let columns = grid.columns();
    let wrapped = row[Column(columns - 1)].flags.contains(Flags::WRAPLINE);
    // Trailing cells that a fresh terminal already holds are left out, unless
    // the row wraps: then every column is written, so the text wraps where it
    // did.
    let end = if wrapped {
        columns
    } else {
        (0..columns)
            .rev()
            .find(|&column| !is_blank(&row[Column(column)]))
            .map_or(0, |column| column + 1)
    };
    for column in 0..end {
        let cell = &row[Column(column)];
        if cell
            .flags
            .intersects(Flags::WIDE_CHAR_SPACER | Flags::LEADING_WIDE_CHAR_SPACER)
        {
            continue;
        }
        let next = Pen::of(cell);
        if next != *pen {
            next.write(out);
            *pen = next;
        }
        out.push(cell.c);
        if let Some(marks) = cell.zerowidth() {
            out.extend(marks.iter());
        }
    }
    wrapped
}

fn is_blank(cell: &Cell) -> bool {
    cell.c == ' ' && cell.zerowidth().is_none() && Pen::of(cell) == Pen::default()
}

fn write_cursor(out: &mut String, grid: &Grid<Cell>) {
    let point = grid.cursor.point;
    let _ = write!(out, "\x1b[{};{}H", point.line.0 + 1, point.column.0 + 1);
    Pen::of(&grid.cursor.template).write(out);
}

fn write_modes<T: EventListener>(out: &mut String, term: &Term<T>) {
    let mode = *term.mode();
    let private = [
        (TermMode::APP_CURSOR, 1),
        (TermMode::MOUSE_REPORT_CLICK, 1000),
        (TermMode::MOUSE_DRAG, 1002),
        (TermMode::MOUSE_MOTION, 1003),
        (TermMode::FOCUS_IN_OUT, 1004),
        (TermMode::UTF8_MOUSE, 1005),
        (TermMode::SGR_MOUSE, 1006),
        (TermMode::ALTERNATE_SCROLL, 1007),
        (TermMode::BRACKETED_PASTE, 2004),
    ];
    for (flag, number) in private {
        if mode.contains(flag) {
            let _ = write!(out, "\x1b[?{number}h");
        }
    }
    if !mode.contains(TermMode::LINE_WRAP) {
        out.push_str("\x1b[?7l");
    }
    if !mode.contains(TermMode::SHOW_CURSOR) {
        out.push_str("\x1b[?25l");
    }
    if mode.contains(TermMode::INSERT) {
        out.push_str("\x1b[4h");
    }
    if mode.contains(TermMode::LINE_FEED_NEW_LINE) {
        out.push_str("\x1b[20h");
    }
    if mode.contains(TermMode::APP_KEYPAD) {
        out.push_str("\x1b=");
    }
    let style = term.cursor_style();
    let shape = match style.shape {
        CursorShape::Block | CursorShape::HollowBlock | CursorShape::Hidden => 1,
        CursorShape::Underline => 3,
        CursorShape::Beam => 5,
    };
    let request = if style.shape == DEFAULT_CURSOR.shape {
        0
    } else {
        shape + u8::from(!style.blinking)
    };
    let _ = write!(out, "\x1b[{request} q");
}

/// What SGR sets for a cell: its colours and its drawn flags.
#[derive(Clone, Copy, PartialEq, Eq)]
struct Pen {
    fg: Color,
    bg: Color,
    flags: Flags,
}

impl Default for Pen {
    fn default() -> Self {
        Pen {
            fg: Color::Named(NamedColor::Foreground),
            bg: Color::Named(NamedColor::Background),
            flags: Flags::empty(),
        }
    }
}

impl Pen {
    fn of(cell: &Cell) -> Self {
        Pen {
            fg: cell.fg,
            bg: cell.bg,
            flags: cell.flags & DRAWN,
        }
    }

    /// One SGR sequence, starting from a reset, that sets this pen.
    fn write(&self, out: &mut String) {
        out.push_str("\x1b[0");
        for (flag, code) in [
            (Flags::BOLD, "1"),
            (Flags::DIM, "2"),
            (Flags::ITALIC, "3"),
            (Flags::UNDERLINE, "4"),
            (Flags::DOUBLE_UNDERLINE, "4:2"),
            (Flags::UNDERCURL, "4:3"),
            (Flags::DOTTED_UNDERLINE, "4:4"),
            (Flags::DASHED_UNDERLINE, "4:5"),
            (Flags::INVERSE, "7"),
            (Flags::HIDDEN, "8"),
            (Flags::STRIKEOUT, "9"),
        ] {
            if self.flags.contains(flag) {
                out.push(';');
                out.push_str(code);
            }
        }
        write_color(out, self.fg, 30);
        write_color(out, self.bg, 40);
        out.push('m');
    }
}

/// `base` is 30 for the foreground and 40 for the background.
fn write_color(out: &mut String, color: Color, base: u16) {
    match color {
        Color::Spec(rgb) => {
            let _ = write!(out, ";{};2;{};{};{}", base + 8, rgb.r, rgb.g, rgb.b);
        }
        Color::Indexed(index) => {
            let _ = write!(out, ";{};5;{index}", base + 8);
        }
        Color::Named(named) => {
            let index = named as u16;
            match named {
                NamedColor::Foreground
                | NamedColor::Background
                | NamedColor::Cursor
                | NamedColor::BrightForeground
                | NamedColor::DimForeground => {}
                _ if index < 8 => {
                    let _ = write!(out, ";{}", base + index);
                }
                _ if index < 16 => {
                    let _ = write!(out, ";{}", base + 60 + index - 8);
                }
                // The dim colours are drawn from DIM, which the flags carry.
                _ => {
                    let _ = write!(out, ";{}", base + (index - NamedColor::DimBlack as u16));
                }
            }
        }
    }
}

/// _Clear Terminal_ on the model (LC-291a 3.3): what xterm.js's own `clear`
/// does to its buffer, done to the grid directly. The cursor's line becomes
/// the top one with the cursor on it, every line below it is blank, and the
/// scrollback goes. Like xterm's, it does nothing with the cursor already on
/// the top line and no scrollback.
///
/// It goes through no parser, so a sequence the program had half written when
/// the clear arrived is finished by its next bytes as if nothing came between.
pub fn clear<T: EventListener>(term: &mut Term<T>) {
    let grid = term.grid_mut();
    let line = grid.cursor.point.line.0.max(0);
    if line == 0 && grid.history_size() == 0 {
        return;
    }
    let rows = grid.screen_lines() as i32;
    if line > 0 {
        grid.scroll_up::<Color>(&(Line(0)..Line(rows)), line as usize);
        grid.cursor.point.line = Line(0);
    }
    grid.reset_region::<Color, _>(Line(1)..);
    grid.clear_history();
}

#[cfg(test)]
mod tests {
    use super::*;
    use alacritty_terminal::event::VoidListener;
    use alacritty_terminal::term::Config;
    use alacritty_terminal::vte::ansi::Processor;

    fn model(columns: usize, rows: usize, bytes: &[u8]) -> Term<VoidListener> {
        let mut term = Term::new(
            Config::default(),
            &Size {
                cols: columns as u16,
                rows: rows as u16,
            },
            VoidListener,
        );
        let mut parser: Processor = Processor::new();
        parser.advance(&mut term, bytes);
        term
    }

    /// Every cell of every line from `-history` to the bottom, as a comparable
    /// value: the character, its marks, colours and every flag.
    fn cells(term: &Term<VoidListener>, history: usize) -> Vec<String> {
        let grid = term.grid();
        let top = -(grid.history_size().min(history) as i32);
        (top..grid.screen_lines() as i32)
            .map(|line| {
                let row = &grid[Line(line)];
                (0..grid.columns())
                    .map(|column| {
                        let cell = &row[Column(column)];
                        format!(
                            "{:?}{:?}|{:?}|{:?}|{:?}",
                            cell.c,
                            cell.zerowidth(),
                            cell.fg,
                            cell.bg,
                            cell.flags
                        )
                    })
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .collect()
    }

    fn assert_same(original: &Term<VoidListener>, replayed: &Term<VoidListener>, history: usize) {
        assert_eq!(
            original.grid().history_size().min(history),
            replayed.grid().history_size().min(history),
            "the history lengths differ"
        );
        let (a, b) = (cells(original, history), cells(replayed, history));
        for (index, (left, right)) in a.iter().zip(&b).enumerate() {
            assert_eq!(left, right, "line {index} from the top differs");
        }
        assert_eq!(
            original.grid().cursor.point,
            replayed.grid().cursor.point,
            "cursor"
        );
        let modes = TermMode::ANY & !TermMode::VI;
        assert_eq!(*original.mode() & modes, *replayed.mode() & modes, "modes");
        assert_eq!(
            original.cursor_style(),
            replayed.cursor_style(),
            "cursor style"
        );
    }

    /// Replay `bytes`' snapshot into a fresh model and require it to match.
    fn round_trip(columns: usize, rows: usize, bytes: &[u8], history: usize) -> Term<VoidListener> {
        let mut original = model(columns, rows, bytes);
        let snapshot = snapshot(&mut original, history);
        let replayed = model(columns, rows, &snapshot);
        assert_same(&original, &replayed, history);
        replayed
    }

    #[test]
    fn a_cursor_no_program_set_is_left_to_the_pane() {
        let config = Config {
            default_cursor_style: DEFAULT_CURSOR,
            ..Config::default()
        };
        let size = Size { cols: 20, rows: 5 };
        let mut term = Term::new(config, &size, VoidListener);
        let said = |term: &mut Term<VoidListener>| {
            String::from_utf8(snapshot(term, 0)).expect("a snapshot is UTF-8")
        };
        assert!(said(&mut term).contains("\x1b[0 q"));
        // Nor is it a request when a curses program shows its normal cursor.
        let mut parser: Processor = Processor::new();
        parser.advance(&mut term, b"\x1b[?12;25h\x1b[?12l\x1b[?25h");
        assert!(said(&mut term).contains("\x1b[0 q"));
        // One a program did set is named, with its blinking.
        parser.advance(&mut term, b"\x1b[2 q");
        assert!(said(&mut term).contains("\x1b[2 q"));
        parser.advance(&mut term, b"\x1b[5 q\x1b[?12l");
        assert!(said(&mut term).contains("\x1b[6 q"));
        // Its reset is the default again.
        parser.advance(&mut term, b"\x1b[6 q");
        assert!(said(&mut term).contains("\x1b[6 q"));
        parser.advance(&mut term, b"\x1b[0 q");
        assert!(said(&mut term).contains("\x1b[0 q"));
    }

    #[test]
    fn plain_text_and_the_cursor_round_trip() {
        round_trip(20, 5, b"hello\r\nworld", 100);
    }

    #[test]
    fn colours_and_attributes_round_trip() {
        round_trip(
            40,
            6,
            b"\x1b[1;31mred bold\x1b[0m \x1b[3;4;92mbright\x1b[0m\r\n\
              \x1b[38;5;208mindexed\x1b[48;2;10;20;30mrgb bg\x1b[0m\r\n\
              \x1b[7minverse\x1b[0m \x1b[2;9mdim strike\x1b[0m\r\n\
              \x1b[44m   \x1b[0m <- coloured blanks\r\n\
              \x1b[4:3mcurl\x1b[0m\x1b[33m",
            100,
        );
    }

    #[test]
    fn scrollback_and_wrapped_lines_round_trip() {
        let mut bytes = Vec::new();
        for n in 0..30 {
            bytes.extend_from_slice(format!("line {n}\r\n").as_bytes());
        }
        bytes.extend_from_slice(b"a line long enough to wrap twice across a narrow screen");
        let replayed = round_trip(16, 4, &bytes, 1000);
        assert!(replayed.grid().history_size() > 20);
    }

    #[test]
    fn only_the_last_lines_of_scrollback_are_carried() {
        let mut bytes = Vec::new();
        for n in 0..50 {
            bytes.extend_from_slice(format!("line {n}\r\n").as_bytes());
        }
        let mut original = model(10, 3, &bytes);
        let replayed = model(10, 3, &snapshot(&mut original, 5));
        assert_eq!(replayed.grid().history_size(), 5);
        assert_same(&original, &replayed, 5);
    }

    #[test]
    fn wide_characters_and_combining_marks_round_trip() {
        round_trip(12, 3, "日本語 e\u{301} 🦀x".as_bytes(), 10);
    }

    #[test]
    fn a_wide_character_wrapping_at_the_margin_round_trips() {
        round_trip(5, 3, "abcd日本".as_bytes(), 10);
    }

    /// A full-screen program (vim, less) on the alternate screen, with a
    /// prompt and output on the main screen under it.
    const VIM: &[u8] = b"$ ls\r\nfile-one  file-two\r\n$ vim notes\
        \x1b[?1049h\x1b[?1h\x1b=\x1b[?2004h\x1b[H\x1b[2J\
        \x1b[1;1H\x1b[1mfirst\x1b[0m line\x1b[2;1H~\x1b[3;1H~\
        \x1b[4;1H\x1b[7m notes.txt \x1b[0m\x1b[1;3H\x1b[6 q";

    #[test]
    fn the_alternate_screen_round_trips_over_the_main_one() {
        round_trip(30, 4, VIM, 100);
    }

    #[test]
    fn leaving_the_alternate_screen_after_a_replay_shows_the_main_screen() {
        let mut original = model(30, 4, VIM);
        let mut replayed = model(30, 4, &snapshot(&mut original, 100));
        let mut parser: Processor = Processor::new();
        let leave = b"\x1b[?1049l\x1b[?1l\x1b>\x1b[?2004l\x1b[0 q";
        parser.advance(&mut original, leave);
        let mut parser: Processor = Processor::new();
        parser.advance(&mut replayed, leave);
        assert_same(&original, &replayed, 100);
        assert!(cells(&replayed, 0)[1].contains("'f'"), "file-one is back");
    }

    #[test]
    fn taking_a_snapshot_leaves_the_model_as_it_was() {
        let mut term = model(30, 4, VIM);
        let before = cells(&term, 100);
        let cursor = term.grid().cursor.point;
        let mode = *term.mode();
        let first = snapshot(&mut term, 100);
        assert_eq!(cells(&term, 100), before);
        assert_eq!(term.grid().cursor.point, cursor);
        assert_eq!(*term.mode(), mode);
        assert_eq!(
            snapshot(&mut term, 100),
            first,
            "a second snapshot is the same"
        );
    }

    #[test]
    fn a_hidden_cursor_and_no_autowrap_round_trip() {
        round_trip(10, 3, b"x\x1b[?25l\x1b[?7l\x1b[4h", 10);
    }

    #[test]
    fn a_snapshot_over_its_limit_drops_history_and_keeps_the_screen() {
        let mut bytes = Vec::new();
        for n in 0..200 {
            bytes.extend_from_slice(format!("\x1b[3{}mline {n}\r\n", n % 8).as_bytes());
        }
        bytes.extend_from_slice(b"\x1b[0mthe prompt");
        let mut term = model(20, 4, &bytes);
        let whole = snapshot(&mut term, 1000);
        let limit = whole.len() / 4;
        let bounded = snapshot_within(&mut term, 1000, limit);
        assert!(bounded.len() <= limit, "{} > {limit}", bounded.len());
        let replayed = model(20, 4, &bounded);
        assert!(replayed.grid().history_size() > 0, "some history survives");
        assert!(replayed.grid().history_size() < 200, "not all of it");
        assert_same(&term, &replayed, 0);
    }

    fn text(term: &Term<VoidListener>) -> Vec<String> {
        let grid = term.grid();
        let top = -(grid.history_size() as i32);
        (top..grid.screen_lines() as i32)
            .map(|line| {
                let row = &grid[Line(line)];
                (0..grid.columns())
                    .map(|column| row[Column(column)].c)
                    .collect::<String>()
                    .trim_end()
                    .to_owned()
            })
            .collect()
    }

    #[test]
    fn clearing_keeps_only_the_cursors_line_at_the_top() {
        // Scrollback, then a cursor moved up above a line that is still drawn.
        let mut term = model(10, 4, b"a\r\nb\r\nc\r\nd\r\n$ \r\ne\x1b[A\x1b[3G");
        clear(&mut term);
        assert_eq!(text(&term), ["$", "", "", ""]);
        assert_eq!(term.grid().history_size(), 0);
        let cursor = term.grid().cursor.point;
        assert_eq!((cursor.line, cursor.column), (Line(0), Column(2)));
    }

    #[test]
    fn clearing_on_the_top_line_with_no_scrollback_changes_nothing() {
        let mut term = model(10, 3, b"$ \x1b[3;1Hbelow\x1b[1;3H");
        clear(&mut term);
        assert_eq!(text(&term), ["$", "", "below"]);
    }

    #[test]
    fn clearing_between_two_halves_of_a_sequence_leaves_it_whole() {
        // One parser throughout, as the host's reader has: the write ends
        // inside `ESC [ 31 m`, and the clear lands before the rest of it.
        let mut term = model(20, 3, b"");
        let mut parser: Processor = Processor::new();
        parser.advance(&mut term, b"old\r\n$ \x1b[3");
        clear(&mut term);
        parser.advance(&mut term, b"1mRED");
        assert_eq!(text(&term), ["$ RED", "", ""]);
        let cell = &term.grid()[Line(0)][Column(2)];
        assert_eq!(cell.fg, Color::Named(NamedColor::Red));
    }
}
