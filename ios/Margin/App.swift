import UIKit
import WebKit
import UniformTypeIdentifiers

@main final class App: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application:UIApplication,didFinishLaunchingWithOptions options:[UIApplication.LaunchOptionsKey:Any]?=nil)->Bool {
        let w=UIWindow(frame:UIScreen.main.bounds)
        w.rootViewController=Notebook()
        window=w;w.makeKeyAndVisible();return true
    }
}
final class CanvasFiles: NSObject, WKURLSchemeHandler {
    func webView(_ webView:WKWebView,start task:WKURLSchemeTask) {
        do {
            guard let url=task.request.url,url.host=="canvas",let root=Bundle.main.url(forResource:"Web",withExtension:nil) else {throw URLError(.fileDoesNotExist)}
            let path=url.path=="/" || url.path.isEmpty ? "index.html" : String(url.path.dropFirst())
            let file=root.appendingPathComponent(path).standardizedFileURL
            guard file.path.hasPrefix(root.standardizedFileURL.path+"/") else {throw URLError(.noPermissionsToReadFile)}
            let data=try Data(contentsOf:file)
            let mime=["js":"text/javascript","css":"text/css","html":"text/html","woff2":"font/woff2"][file.pathExtension] ?? UTType(filenameExtension:file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
            task.didReceive(URLResponse(url:url,mimeType:mime,expectedContentLength:data.count,textEncodingName:nil))
            task.didReceive(data);task.didFinish()
        }catch{task.didFailWithError(error)}
    }
    func webView(_ webView:WKWebView,stop task:WKURLSchemeTask){}
}
@MainActor final class Notebook:UIViewController,WKScriptMessageHandlerWithReply,WKNavigationDelegate {
    private let plan=Plan()
    private var web:WKWebView!
    override func viewDidLoad(){
        super.viewDidLoad()
        let cfg=WKWebViewConfiguration()
        cfg.setURLSchemeHandler(CanvasFiles(),forURLScheme:"margin")
        cfg.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"marginPad")
        web=WKWebView(frame:.zero,configuration:cfg);web.navigationDelegate=self
        view.backgroundColor = .systemBackground
        web.translatesAutoresizingMaskIntoConstraints=false;view.addSubview(web)
        let g=view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([web.topAnchor.constraint(equalTo:g.topAnchor),web.bottomAnchor.constraint(equalTo:g.bottomAnchor),web.leadingAnchor.constraint(equalTo:g.leadingAnchor),web.trailingAnchor.constraint(equalTo:g.trailingAnchor)])
        web.load(URLRequest(url:URL(string:"margin://canvas/index.html")!))
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        let u=action.request.url
        decisionHandler(u?.scheme=="margin" && u?.host=="canvas" ? .allow : .cancel)
    }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping(Any?,String?)->Void){
        let origin=message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame,origin.protocol=="margin",origin.host=="canvas",let input=message.body as? JSON else {replyHandler(nil,"Unknown notebook source.");return}
        Task {
            do {replyHandler(try await plan.perform(input,from:self),nil)}
            catch {replyHandler(nil,error.localizedDescription)}
        }
    }
}
