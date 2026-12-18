import Cocoa
import ApplicationServices

// The self-test uses the normal phrase and cursor logic. Its only destination
// is an offscreen text view, even if Lipcontext already has Accessibility.
final class TypingCheck {
    private let note = NSTextView()
    lazy var typing: Typing = {
        let field = AXUIElementCreateApplication(getpid()) // Identity only
        return Typing(focus: { [note] in
            let range = note.selectedRange()
            guard range.length == 0 else { return nil }
            return Target(pid: getpid(), field: field, position: range.location, app: "Test note")
        }, replace: { [note] _, text in
            note.insertText(text, replacementRange: note.selectedRange())
            return true
        })
    }()

    func verify(_ caption: String) -> Bool {
        guard caption.contains("bat"), note.string == caption else { return false }
        typing.begin(10)
        typing.begin(11)
        typing.insert(10, "Next.", list: false)
        typing.insert(11, "• Milk\n• Bread", list: true)
        typing.insert(11, "Duplicate", list: false)
        typing.begin(12)
        note.setSelectedRange(NSRange(location: 0, length: 0))
        typing.insert(12, "Moved cursor", list: false)
        typing.begin(13)
        typing.clear()
        typing.insert(13, "Cancelled", list: false)
        return note.string == caption + " Next.\n• Milk\n• Bread"
    }
}
