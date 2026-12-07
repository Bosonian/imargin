import UIKit
import Network
import SafariServices
import CryptoKit

@MainActor final class LocalSignIn: NSObject, SFSafariViewControllerDelegate {
    private var listener: NWListener?
    private var browser: SFSafariViewController?
    private var completion: CheckedContinuation<(String,String,String), Error>?
    private var timeout: Task<Void,Never>?
    private var clients = [NWConnection]()
    private var callback = ""
    private var state = ""
    private var savedClient: String?

    func run(from presenter: UIViewController, client: String?, host: String, nonce: String, verifier: String) async throws -> (String,String,String) {
        guard completion == nil else { throw MarginError("Sign-in is already open.") }
        state = try randomValue()
        savedClient = client
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host:"127.0.0.1",port:.any)
        let server = try NWListener(using:params)
        listener = server
        return try await withCheckedThrowingContinuation { continuation in
            completion = continuation
            // Network.framework delivers these callbacks on the main queue selected below.
            server.newConnectionHandler = { [weak self] connection in
                MainActor.assumeIsolated {
                    guard let self, self.clients.count < 8 else { connection.cancel(); return }
                    self.clients.append(connection)
                    connection.start(queue:.main)
                    self.receive(connection,Data())
                }
            }
            server.stateUpdateHandler = { [weak self] stage in
                MainActor.assumeIsolated {
                    guard let self, self.completion != nil else { return }
                    switch stage {
                    case .ready:
                        guard let port = server.port else { self.finish(.failure(MarginError("Could not start local sign-in."))); return }
                        self.callback = "http://127.0.0.1:\(port.rawValue)/auth/callback"
                        var u = URLComponents(string:issuer+"/api/accounts/authorize")!
                        var fields = ["client_id":client ?? "dynamic_agent_client","response_type":"code","ext_agent_host_id":host,"resource":resource,
                                      "redirect_uri":self.callback,"scope":"openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
                                      "state":self.state,"nonce":nonce,"code_challenge_method":"S256","code_challenge":Data(SHA256.hash(data:Data(verifier.utf8))).url64]
                        if client == nil { fields["agent_name_hint"] = "Margin" }
                        u.queryItems = fields.map { URLQueryItem(name:$0.key,value:$0.value) }
                        guard let address = u.url else { self.finish(.failure(MarginError("Could not open sign-in."))); return }
                        let safari = SFSafariViewController(url:address)
                        self.browser = safari; safari.delegate = self
                        presenter.present(safari,animated:true)
                    case .failed(let error): self.finish(.failure(error))
                    default: break
                    }
                }
            }
            timeout = Task { [weak self] in
                try? await Task.sleep(nanoseconds:240_000_000_000)
                if !Task.isCancelled { self?.finish(.failure(MarginError("Sign-in timed out. Tap Send to try again."))) }
            }
            server.start(queue:.main)
        }
    }
    private func receive(_ c:NWConnection,_ prefix:Data) {
        c.receive(minimumIncompleteLength:1,maximumLength:8192) { [weak self] chunk,_,ended,error in
            MainActor.assumeIsolated {
                guard let self else { c.cancel(); return }
                let bytes = prefix+(chunk ?? Data())
                guard bytes.count <= 16_384, error == nil else { self.close(c);return }
                guard let raw = String(data:bytes,encoding:.utf8),raw.contains("\r\n\r\n") else {
                    if ended { self.close(c) } else { self.receive(c,bytes) };return
                }
                let words = raw.components(separatedBy:"\r\n")[0].split(separator:" ")
                let path = words.count == 3 && words[0] == "GET" ? String(words[1]) : ""
                let url = URLComponents(string:path)
                func value(_ name:String)->String? {
                    let hits=url?.queryItems?.filter{$0.name == name} ?? []
                    return hits.count == 1 ? hits[0].value : nil
                }
                let valid = url?.path == "/auth/callback" && value("state") == self.state && self.completion != nil
                let client = value("client_id") ?? self.savedClient
                let code = value("code") ?? ""
                let success = valid && value("error") == nil && !code.isEmpty && client != nil && client != "dynamic_agent_client" && (self.savedClient == nil || self.savedClient == client)
                let message = success ? "Return to Margin." : "This sign-in request could not be completed."
                let response = "HTTP/1.1 "+(success ? "200 OK" : "400 Bad Request")+"\r\nContent-Type: text/plain\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: \(message.utf8.count)\r\n\r\n"+message
                c.send(content:Data(response.utf8),completion:.contentProcessed { _ in
                    MainActor.assumeIsolated {
                        self.close(c)
                        guard valid else {return}
                        if success, let client {self.finish(.success((code,client,self.callback)))}
                        else {self.finish(.failure(MarginError("ChatGPT plan authorization was canceled or unavailable.")))}
                    }
                })
            }
        }
    }
    private func close(_ c:NWConnection){ c.cancel();clients.removeAll{$0 === c} }
    private func finish(_ result:Result<(String,String,String),Error>) {
        guard let continuation=completion else {return}
        completion=nil; timeout?.cancel();timeout=nil
        listener?.cancel();listener=nil
        for c in clients {c.cancel()};clients.removeAll()
        browser?.dismiss(animated:true);browser=nil
        continuation.resume(with:result)
    }
    nonisolated func safariViewControllerDidFinish(_ controller:SFSafariViewController) {
        Task { @MainActor in
            if self.browser === controller { self.finish(.failure(MarginError("Sign-in canceled."))) }
        }
    }
}
