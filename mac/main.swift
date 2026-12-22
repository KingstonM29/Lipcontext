import Cocoa
import WebKit
import ApplicationServices

final class Controller: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate {
    var window:Window!
    var web:WKWebView!
    var server:LocalAssets!
    var origin:URL!
    let status=NSTextField(labelWithString:"Not typing · Click Type at cursor to write in another app")
    let button=NSButton(title:"Type at cursor",target:nil,action:nil)
    let checking=CommandLine.arguments.contains("--check")
    private lazy var typingCheck = TypingCheck()
    private lazy var practiceCheck = PracticeStore.temporary()
    private lazy var typing = checking ? typingCheck.typing : Typing()
    private lazy var claudeCheck = ClaudeBridge.check()
    private var practiceLoaded:(()->Void)?
    private var permission:Timer?
    private var cameraOn=false
    private var small=false
    private var menuBar:MenuBar!
    private var watching:NSKeyValueObservation?
    private var previous:NSRunningApplication?
    var capturing:Bool {web.cameraCaptureState == .active}
    var enabled=false
    var full=NSRect.zero
    func applicationDidFinishLaunching(_ notification:Notification){
        let menu=NSMenu()
        let item=NSMenuItem()
        menu.addItem(item)
        let actions=NSMenu()
        actions.addItem(withTitle:"Close Window",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
        actions.addItem(withTitle:"Quit Lipcontext",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        item.submenu=actions
        // Without this, pasting a key into its field does nothing.
        let edit=NSMenu(title:"Edit")
        edit.addItem(withTitle:"Cut",action:#selector(NSText.cut(_:)),keyEquivalent:"x")
        edit.addItem(withTitle:"Copy",action:#selector(NSText.copy(_:)),keyEquivalent:"c")
        edit.addItem(withTitle:"Paste",action:#selector(NSText.paste(_:)),keyEquivalent:"v")
        edit.addItem(withTitle:"Select All",action:#selector(NSText.selectAll(_:)),keyEquivalent:"a")
        let editing=NSMenuItem()
        editing.submenu=edit
        menu.addItem(editing)
        NSApp.mainMenu=menu
        let config=WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback=[]
        config.userContentController.add(self,name:"lipcontext")
        config.userContentController.addScriptMessageHandler(
            PracticeBridge(store:checking ? practiceCheck : .standard(),origin:{[weak self] in self?.origin}),
            contentWorld:.page,name:"practice")
        let flareRoot = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/Lipcontext/flare")
        let checkRoot = checking ? ProcessInfo.processInfo.environment["LIPCONTEXT_CHECK_FLARE"] : nil
        config.userContentController.addScriptMessageHandler(
            FlareBridge(root: checkRoot.map { URL(fileURLWithPath: $0) } ?? flareRoot,
                        origin: {[weak self] in self?.origin}), contentWorld:.page, name:"flare")
        if checking {UserDefaults().removePersistentDomain(forName:"lipcontext-check")}
        config.userContentController.addScriptMessageHandler(
            SettingsBridge(defaults:checking ? UserDefaults(suiteName:"lipcontext-check")! : .standard,
                           origin:{[weak self] in self?.origin}),contentWorld:.page,name:"settings")
        let page={[weak self] in self?.origin}
        config.userContentController.addScriptMessageHandler(
            checking ? claudeCheck.bridge(page) : ClaudeBridge(defaults:.standard,keys:KeyStore(),origin:page),
            contentWorld:.page,name:"claude")
        if checking {
            config.userContentController.addUserScript(WKUserScript(source:"window.lipcontextCheck=true",injectionTime:.atDocumentStart,forMainFrameOnly:true))
            if checkRoot != nil {
                config.userContentController.addUserScript(WKUserScript(source:"window.checkFlare=true",injectionTime:.atDocumentStart,forMainFrameOnly:true))
            }
            DispatchQueue.main.asyncAfter(deadline:.now()+100){print("Self-test timed out");exit(1)}
        }
        web=WKWebView(frame:.zero,configuration:config)
        web.uiDelegate=self
        web.navigationDelegate=self
        web.underPageBackgroundColor = .black
        let screen=NSScreen.main?.visibleFrame ?? NSRect(x:0,y:0,width:900,height:800)
        window=Window(contentRect:NSRect(x:0,y:0,width:min(1180,screen.width-40),height:min(860,screen.height-55)),
                        styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.title="Lipcontext"
        window.center()
        window.isReleasedWhenClosed=false
        window.delegate=self
        window.appearance=NSAppearance(named:.darkAqua)
        let content=window.contentView!
        status.font = .systemFont(ofSize:12)
        status.maximumNumberOfLines=2
        status.lineBreakMode = .byWordWrapping
        button.target=self
        button.action = #selector(toggle)
        button.isEnabled=false
        for view in [web!,status,button] as [NSView] {
            view.translatesAutoresizingMaskIntoConstraints=false
            content.addSubview(view)
        }
        NSLayoutConstraint.activate([
            button.leadingAnchor.constraint(equalTo:content.leadingAnchor,constant:10),
            button.topAnchor.constraint(equalTo:content.topAnchor,constant:12),
            status.centerYAnchor.constraint(equalTo:button.centerYAnchor),
            status.leadingAnchor.constraint(equalTo:button.trailingAnchor,constant:10),
            status.trailingAnchor.constraint(equalTo:content.trailingAnchor,constant:-8),
            web.topAnchor.constraint(equalTo:content.topAnchor,constant:48),
            web.leadingAnchor.constraint(equalTo:content.leadingAnchor),
            web.trailingAnchor.constraint(equalTo:content.trailingAnchor),
            web.bottomAnchor.constraint(equalTo:content.bottomAnchor)])
        status.setContentCompressionResistancePriority(.defaultLow,for:.horizontal)
        window.minSize=NSSize(width:390,height:320)
        window.secret=checking
        window.makeKeyAndOrderFront(nil)
        if !checking {NSApp.activate(ignoringOtherApps:true)}
        // WebKit suspends a covered window, which would stall the check.
        else {window.level = .floating;window.orderFrontRegardless()}
        menuBar=MenuBar(self)
        watching=web.observe(\.cameraCaptureState){[weak self] _,_ in
            DispatchQueue.main.async {guard let self else {return};self.menuBar.show(on:self.capturing)}
        }
        NSWorkspace.shared.notificationCenter.addObserver(forName:NSWorkspace.didActivateApplicationNotification,object:nil,queue:.main){[weak self] note in
            guard let app=note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,app != .current else {return}
            self?.previous=app
        }
        do {
            server=try LocalAssets(root:Bundle.main.resourceURL!.appendingPathComponent("web"))
            server.start { url in
                guard let url else {self.status.stringValue="Could not start local server.";return}
                self.origin=url
                self.web.load(URLRequest(url:url))
            }
        } catch {status.stringValue=error.localizedDescription}
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool {false}
    // Closing the window keeps the camera and typing running. The menu bar icon
    // or the Dock brings it back, and Quit ends the app.
    func windowShouldClose(_ sender:NSWindow)->Bool {
        shrink(true)
        window.tucked=true
        window.level = .statusBar
        window.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary,.stationary,.ignoresCycle]
        window.orderFrontRegardless()
        if NSApp.isActive,let previous,!previous.isTerminated {
            NSApp.yieldActivation(to:previous)
            previous.activate(from:.current)
        }
        return false
    }
    @objc func show(){
        window.tucked=false
        shrink(false)
        if window.isMiniaturized {window.deminiaturize(nil)}
        if !checking {NSApp.activate(ignoringOtherApps:true)}
        window.makeKeyAndOrderFront(nil)
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows:Bool)->Bool {
        if window.tucked || window.isMiniaturized {show();return false}
        return true
    }
    @objc func toggleCamera(){
        if web.url == origin {web.evaluateJavaScript("document.getElementById('toggle').click()")}
        else if capturing {web.setCameraCaptureState(.none)}
        else {web.load(URLRequest(url:origin))}
    }
    // WebKit pauses a covered window, which would stop the camera. Keep a small
    // panel on top while another app is in use.
    func shrink(_ on:Bool){
        guard on != small,!window.tucked else {return}
        small=on
        if on {
            full=window.frame
            window.level = .floating
            window.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary]
            let screen=(window.screen ?? NSScreen.main!).visibleFrame
            window.setFrame(NSRect(x:screen.maxX-424,y:screen.maxY-408,width:410,height:394),display:true)
        } else {
            window.level = .normal
            window.collectionBehavior=[]
            window.setFrame(full,display:true)
        }
        web.evaluateJavaScript("document.body.classList.toggle('dictating',\(on))")
    }
    func applicationDidResignActive(_ notification:Notification){
        if cameraOn && !checking {shrink(true)}
    }
    func applicationDidBecomeActive(_ notification:Notification){
        // A click inside the panel should reach its buttons, not resize it.
        if !enabled && !window.frame.contains(NSEvent.mouseLocation) {shrink(false)}
    }
    func applicationDidHide(_ notification:Notification){pause()}
    @objc func toggle(){
        if enabled { pause();return }
        guard AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String:true] as CFDictionary) else {
            status.stringValue="Turn on Lipcontext in Privacy & Security → Accessibility. Typing starts once it is on."
            waitForPermission()
            return
        }
        permission?.invalidate()
        enabled=true
        web.evaluateJavaScript("window.dispatchEvent(new Event('lipcontext-start'))")
        shrink(true)
        window.title="Lipcontext · Typing on"
        button.title="Stop typing"
        status.stringValue="Click in Notes or Messages, then mouth a phrase."
    }
    // Finish the click that asked for permission, for up to 15 minutes.
    func waitForPermission(){
        permission?.invalidate()
        let end=Date().addingTimeInterval(900)
        permission=Timer.scheduledTimer(withTimeInterval:1,repeats:true){[weak self] timer in
            guard let self,Date()<end else {timer.invalidate();return}
            guard AXIsProcessTrusted(),button.isEnabled,!enabled else {return}
            timer.invalidate()
            toggle()
        }
    }
    func pause(){
        typing.clear()
        if !cameraOn || NSApp.isActive {shrink(false)}
        guard enabled else {return}
        enabled=false
        button.title="Type at cursor"
        status.stringValue="Not typing · Click Type at cursor to write in another app"
        window.title="Lipcontext"
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        guard let url=action.request.url, url.scheme=="http",url.host=="127.0.0.1",url.port==origin?.port,
              ["/","/lab.html","/practice.html","/calibrate.html","/phrases.html"].contains(url.path),action.targetFrame?.isMainFrame==true
        else {decisionHandler(.cancel);return}
        pause()
        button.isEnabled=false
        decisionHandler(.allow)
    }
    // A closed window must keep drawing, or the camera would stop.
    func checkClosing(){
        let frame=window.frame
        show() // Opening an open window changes nothing.
        window.performClose(nil)
        DispatchQueue.main.asyncAfter(deadline:.now()+2){
            let script="""
            let frames=0;const next=()=>{frames++;requestAnimationFrame(next)};next();
            await new Promise(done=>setTimeout(done,2000));return document.hidden ? 0 : frames
            """
            self.web.callAsyncJavaScript(script,arguments:[:],in:nil,in:.page){ result in
                guard self.window.tucked,case .success(let value)=result,let frames=value as? Int,frames>30 else {
                    print("Background check failed: \(result)")
                    exit(1)
                }
                self.show()
                guard !self.window.tucked,self.window.opacity==1,self.window.frame==frame else {
                    print("The closed window did not come back.")
                    exit(1)
                }
                print("Keeps running with the window closed (\(frames/2) frames a second).")
                self.window.level = .floating
                self.checkPracticePage()
            }
        }
    }
    // Saves through the real page and message channel, into a temporary folder.
    func checkPracticePage(){
        func finish(_ error:String?){
            try? practiceCheck.deleteAll()
            UserDefaults().removePersistentDomain(forName:"lipcontext-check")
            print(error.map{"Practice page check failed: "+$0} ?? "Practice page passed. Only that page can reach recordings.")
            exit(error == nil ? 0 : 1)
        }
        web.callAsyncJavaScript(SettingsBridge.checkScript,arguments:[:],in:nil,in:.page){ result in
            guard case .success(let value)=result,value as? String == "passed" else {finish("calibration: \(result)");return}
            print("Calibration and phrase storage passed.")
        }
        web.callAsyncJavaScript(ClaudeBridge.checkScript,arguments:[:],in:nil,in:.page){ result in
            guard case .success(let value)=result,value as? String == "passed",self.claudeCheck.passed() else {finish("Claude: \(result)");return}
            print("Claude passed without a real key or the internet.")
        }
        web.callAsyncJavaScript(PracticeStore.blockedScript,arguments:[:],in:nil,in:.page){ result in
            guard case .success(let value)=result,value as? String == "blocked" else {finish("live page was not blocked");return}
            self.practiceLoaded={
                self.web.callAsyncJavaScript(PracticeStore.pageScript,arguments:[:],in:nil,in:.page){ result in
                    switch result {
                    case .success(let value): finish(value as? String == "passed" ? nil : "\(value)")
                    case .failure(let error): finish(error.localizedDescription)
                    }
                }
            }
            self.web.load(URLRequest(url:self.origin.appendingPathComponent("practice.html")))
        }
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
        // Leaving the live page also sends a late stop message.
        if webView.url != origin {button.isEnabled=false}
        practiceLoaded?()
        practiceLoaded=nil
    }
    func webView(_ webView: WKWebView,requestMediaCapturePermissionFor source: WKSecurityOrigin,initiatedByFrame frame: WKFrameInfo,type: WKMediaCaptureType,decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let local=source.host=="127.0.0.1" && source.port==origin?.port && frame.isMainFrame
        decisionHandler(local && !checking && type == .camera ? .grant : .deny)
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){
        pause()
        button.isEnabled=false
        status.stringValue="Web content stopped. Reopen Lipcontext."
    }
    func userContentController(_ controller: WKUserContentController,didReceive message:WKScriptMessage){
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url==origin,
              let data=message.body as? [String:Any],let kind=data["kind"] as? String else {return}
        if checking && (kind == "checked" || kind == "error") {
            let text = data["text"] as? String ?? ""
            print(kind, text)
            guard kind == "checked" else { exit(1) }
            if let ms = data["ms"] as? Int, let threads = data["threads"] as? Int {
                print("Read a three second blank clip in \(ms) ms on \(threads) thread\(threads == 1 ? "" : "s").")
            }
            guard typingCheck.verify(text) else {
                print("Type at cursor check failed in the temporary note.")
                exit(1)
            }
            print("Type at cursor passed in a temporary note (simulated focus).")
            guard PracticeStore.check() else {
                print("Practice storage check failed.")
                exit(1)
            }
            print("Practice storage passed in a temporary folder.")
            checkClosing()
            return
        }
        if checking && !["begin","finish","fix"].contains(kind) { return }
        switch kind {
        case "ready": button.isEnabled=true
        case "camera":
            cameraOn=true
            if !NSApp.isActive {shrink(true)}
        case "stop":
            cameraOn=false
            pause()
            button.isEnabled=(data["failed"] as? Bool) != true
        case "reset": typing.clear()
        default:
            guard enabled || checking,let id=data["id"] as? Int else {return}
            if kind=="begin" {status.stringValue=typing.begin(id)}
            if kind=="fix",let text=data["text"] as? String {status.stringValue=typing.fix(id,text)}
            if kind=="finish",let text=data["text"] as? String{
                status.stringValue=typing.insert(id,text,list:data["list"] as? Bool ?? false)
            }
        }
    }
}
let app=NSApplication.shared
let controller=Controller()
app.delegate=controller
app.setActivationPolicy(controller.checking ? .accessory : .regular)
app.run()
