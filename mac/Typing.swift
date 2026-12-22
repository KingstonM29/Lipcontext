import Cocoa
import ApplicationServices

func attribute(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, key as CFString, &value) == .success else {return nil}
    return value
}

// Retain a reference to a field, never its text. Only an empty selection
// in a standard, non-secure editable text control is eligible.
struct Target {
    let pid: pid_t
    let field: AXUIElement
    let position: Int
    let app: String
    static func focused() -> Target? {
        guard AXIsProcessTrusted(), let front=NSWorkspace.shared.frontmostApplication,
              front.processIdentifier != getpid() else {return nil}
        let owner = AXUIElementCreateApplication(front.processIdentifier)
        AXUIElementSetMessagingTimeout(owner,0.25)
        guard let ref = attribute(owner,kAXFocusedUIElementAttribute),
              CFGetTypeID(ref)==AXUIElementGetTypeID() else {return nil}
        let field = ref as! AXUIElement
        guard let role = attribute(field,kAXRoleAttribute) as? String,
              [kAXTextAreaRole,kAXTextFieldRole,kAXComboBoxRole].contains(role),
              (attribute(field,kAXSubroleAttribute) as? String) != kAXSecureTextFieldSubrole,
              (attribute(field,kAXEnabledAttribute) as? Bool) != false,
              let range = attribute(field,kAXSelectedTextRangeAttribute),
              CFGetTypeID(range)==AXValueGetTypeID() else {return nil}
        var selection = CFRange()
        guard AXValueGetValue(range as! AXValue,.cfRange,&selection),selection.length == 0,
              selection.location >= 0 else {return nil}
        var writable = DarwinBoolean(false)
        guard AXUIElementIsAttributeSettable(field,kAXSelectedTextAttribute as CFString,&writable) == .success,
              writable.boolValue else {return nil}
        return Target(pid:front.processIdentifier,field:field,position:selection.location,app:front.localizedName ?? "app")
    }
    func sameField(_ other:Target) -> Bool {
        pid==other.pid && CFEqual(field,other.field)
    }
}

final class Typing {
    private let focus: () -> Target?
    private let replace: (Target, String) -> Bool
    private let select: (Target, NSRange) -> String?

    init(focus: @escaping () -> Target? = Target.focused,
         replace: @escaping (Target, String) -> Bool = { target, content in
             // Native text replacement only. No clipboard, Return, paste or Send.
             AXUIElementSetAttributeValue(target.field, kAXSelectedTextAttribute as CFString,
                                          content as CFString) == .success
         },
         select: @escaping (Target, NSRange) -> String? = { target, range in
             // Read back only the range being fixed.
             var range = CFRange(location: range.location, length: range.length)
             guard let value = AXValueCreate(.cfRange, &range),
                   AXUIElementSetAttributeValue(target.field, kAXSelectedTextRangeAttribute as CFString, value) == .success
             else {return nil}
             return attribute(target.field, kAXSelectedTextAttribute) as? String
         }) {
        self.focus = focus
        self.replace = replace
        self.select = select
    }

    var pending:[Int:Target]=[:]
    var last:Target?
    var previousList=false
    // The latest phrase this app typed, kept only so it can be fixed.
    private var typed:(id:Int,prefix:String,content:String)?
    func clear(){
        pending.removeAll()
        last=nil
        typed=nil
        previousList=false
    }
    @discardableResult
    func begin(_ id:Int) -> String {
        if pending.count>=12 {pending.removeAll()}
        guard let target=focus() else {return "Click in an editable text field."}
        pending[id]=target
        return "Reading for " + target.app
    }
    @discardableResult
    func insert(_ id:Int,_ text:String,list:Bool) -> String {
        guard let anchor=pending.removeValue(forKey:id),
              let target=focus(),anchor.sameField(target),anchor.position==target.position
        else {return "Skipped · keep the same cursor until the phrase finishes."}
        let trimmed=text.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !trimmed.isEmpty,trimmed.utf16.count<=1200 else {return "No text inserted."}
        let continued=last.map{$0.sameField(target) && $0.position==target.position} ?? false
        // A removed phrase leaves its place to the next one.
        let gap=typed.flatMap{$0.content.isEmpty ? $0.prefix : nil}
        let prefix=continued ? gap ?? ((list || previousList) ? "\n" : " ") : ""
        let content=prefix+trimmed
        guard replace(target, content)
        else {return "Cannot insert here. Use Copy in Lipcontext."}
        moved(from:target,by:content.utf16.count)
        typed=(id,prefix,content)
        previousList=list
        return "Inserted in " + target.app
    }
    // Phrases already under way expect the cursor after the new text.
    private func moved(from target:Target,by count:Int){
        let next=Target(pid:target.pid,field:target.field,position:target.position+count,app:target.app)
        for (key,item) in pending where item.sameField(target) && item.position==target.position {pending[key]=next}
        last=next
    }
    // Replace the latest phrase, if the cursor is still right after it and the
    // text is unchanged. Anything else is left alone.
    @discardableResult
    func fix(_ id:Int,_ text:String) -> String {
        guard let old=typed,old.id==id,let target=focus(),let last,
              last.sameField(target),last.position==target.position
        else {return "Typed text not changed · the cursor moved."}
        let trimmed=text.trimmingCharacters(in:.whitespacesAndNewlines)
        guard trimmed.utf16.count<=1200 else {return "Typed text not changed."}
        let content=trimmed.isEmpty ? "" : old.prefix+trimmed
        let length=old.content.utf16.count
        guard select(target,NSRange(location:target.position-length,length:length)) == old.content,
              replace(target,content)
        else {
            _=select(target,NSRange(location:target.position,length:0))
            return "Typed text not changed · edit it by hand."
        }
        moved(from:target,by:content.utf16.count-length)
        typed=(id,old.prefix,content)
        return (trimmed.isEmpty ? "Removed from " : "Fixed in ") + target.app
    }
}
