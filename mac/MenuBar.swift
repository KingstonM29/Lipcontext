import Cocoa

// The icon at the top right. Solid lips mean the camera is on.
final class MenuBar: NSObject, NSMenuDelegate {
    private let item=NSStatusBar.system.statusItem(withLength:NSStatusItem.squareLength)
    private unowned let controller:Controller
    init(_ controller:Controller){
        self.controller=controller
        super.init()
        let menu=NSMenu()
        menu.autoenablesItems=false
        menu.delegate=self
        item.menu=menu
        show(on:false)
    }
    func show(on:Bool){
        let image=Bundle.main.image(forResource:on ? "MenuOn" : "MenuOff")
        image?.size=NSSize(width:18,height:18)
        image?.isTemplate=true
        let text=on ? "Lipcontext, camera on" : "Lipcontext, camera off"
        image?.accessibilityDescription=text
        item.button?.image=image
        item.button?.toolTip=text
    }
    func menuNeedsUpdate(_ menu:NSMenu){
        menu.removeAllItems()
        func add(_ title:String,_ action:Selector?,_ target:AnyObject?,on:Bool=true){
            let entry=NSMenuItem(title:title,action:action,keyEquivalent:"")
            entry.target=target
            entry.isEnabled=on && action != nil
            menu.addItem(entry)
        }
        let camera=controller.capturing
        add(controller.enabled ? controller.status.stringValue : camera ? "Camera on" : "Camera off",nil,nil)
        menu.addItem(.separator())
        add("Open Lipcontext",#selector(Controller.show),controller)
        add(camera ? "Stop camera" : "Start camera",#selector(Controller.toggleCamera),controller)
        add(controller.button.title,#selector(Controller.toggle),controller,on:controller.button.isEnabled)
        menu.addItem(.separator())
        add("Quit Lipcontext",#selector(NSApplication.terminate(_:)),NSApp)
    }
}

// WebKit pauses a closed window, which would stop the camera. A closed window
// stays in place instead, fully clear and ignoring clicks and keys.
final class Window: NSWindow {
    var tucked=false {didSet {blend()}}
    // The self-check never shows on screen. `opacity` is what it would be.
    var secret=false {didSet {blend()}}
    private(set) var opacity:CGFloat=1
    private func blend(){
        opacity=tucked ? 0 : 1
        alphaValue=secret ? 0 : opacity
        ignoresMouseEvents=tucked || secret
        hasShadow = !tucked && !secret
    }
    override var canBecomeKey:Bool {!tucked}
    override var canBecomeMain:Bool {!tucked}
}
