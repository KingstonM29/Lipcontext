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
        }, select: { [note] _, range in
            guard range.location >= 0, NSMaxRange(range) <= note.string.utf16.count else { return nil }
            note.setSelectedRange(range)
            return (note.string as NSString).substring(with: range)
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
        guard note.string == caption + " Next.\n• Milk\n• Bread" else { return false }
        return verifyFixes()
    }

    // A fix may only touch the text typed last, and only if nobody changed it.
    private func verifyFixes() -> Bool {
        let end = { [note] in note.setSelectedRange(NSRange(location: note.string.utf16.count, length: 0)) }
        note.string = "Mine. "
        end()
        typing.clear()
        typing.begin(20)
        typing.insert(20, "Send the vote.", list: false)
        typing.begin(21) // The next phrase starts before the fix arrives.
        typing.fix(20, "Send the boat 🚤.")
        typing.insert(21, "Thanks.", list: false)
        guard note.string == "Mine. Send the boat 🚤. Thanks." else { return false }
        typing.fix(20, "Too old")
        typing.fix(21, "")
        guard note.string == "Mine. Send the boat 🚤." else { return false }
        typing.fix(21, "Again.")
        guard note.string == "Mine. Send the boat 🚤. Again." else { return false }
        note.setSelectedRange(NSRange(location: 2, length: 0))
        typing.fix(21, "Moved cursor")
        note.string = "Mine. Send the boat 🚤. AGAIN."
        end()
        typing.fix(21, "Edited by hand")
        guard note.string == "Mine. Send the boat 🚤. AGAIN.",
              note.selectedRange() == NSRange(location: note.string.utf16.count, length: 0) else { return false }
        typing.clear()
        typing.fix(21, "After stopping")
        guard note.string == "Mine. Send the boat 🚤. AGAIN." else { return false }
        note.string = ""
        typing.begin(30)
        typing.insert(30, "Wrong.", list: false)
        typing.fix(30, "")
        typing.begin(31)
        typing.insert(31, "Right.", list: false)
        return note.string == "Right."
    }
}
