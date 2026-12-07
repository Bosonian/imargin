import UIKit

@MainActor final class Plan {
    private let auth = LocalSignIn()
    private var catalog = [JSON]()
    private var busy = false
    private let prefs = UserDefaults.standard
    private var model: String {
        get { prefs.string(forKey:"model") ?? "" }
        set { prefs.set(newValue,forKey:"model") }
    }
    private func info(_ s:Session?) -> JSON {
        ["connected":s != nil,"email":s?.email ?? "","model":model,"models":catalog.map{["id":$0["slug"] as? String ?? "","name":$0["display_name"] as? String ?? $0["slug"] as? String ?? ""]}]
    }
    func perform(_ input:JSON,from presenter:UIViewController) async throws -> JSON {
        guard !busy else {throw MarginError("Wait for the current request to finish.")}
        busy=true;defer{busy=false}
        let action=input["action"] as? String
        var s=try Vault.read()
        if action=="signOut" {
            var revoked=true
            if let s {
                do {
                    let metadata=try await requestJSON(URLRequest(url:URL(string:issuer+"/.well-known/openid-configuration")!))
                    let req=formRequest(try providerURL(metadata["revocation_endpoint"]),["token":s.refresh,"token_type_hint":"refresh_token","client_id":s.client])
                    _=try await requestJSON(req)
                } catch {revoked=false}
            }
            try Vault.clear();catalog=[];model=""
            if !revoked {throw MarginError("Signed out on this iPad. Remote revocation was unconfirmed. You can disconnect Margin in ChatGPT settings.")}
            return info(nil)
        }
        if action=="status" && s==nil {return info(nil)}
        if action=="connect" || (action=="ask" && s==nil) {
            let client=prefs.string(forKey:"registration")
            let nonce=try randomValue(),verifier=try randomValue()
            let host=prefs.string(forKey:"host") ?? "urn:uuid:"+UUID().uuidString.lowercased()
            prefs.set(host,forKey:"host")
            let (code,id,callback)=try await auth.run(from:presenter,client:client,host:host,nonce:nonce,verifier:verifier)
            let token=try await tokens(["grant_type":"authorization_code","client_id":id,"code":code,"code_verifier":verifier,"redirect_uri":callback,"resource":resource])
            guard let jwt=token["id_token"] as? String else {throw MarginError("ChatGPT did not return an ID token.")}
            let (subject,email)=try await verifyIdentity(jwt,client:id,nonce:nonce)
            if let client, client==id, let prior=prefs.string(forKey:"subject"),subject != prior {throw MarginError("Sign in with the account registered on this iPad.")}
            let connected=try session(token,id,subject,email,jwt,nil)
            try Vault.write(connected)
            prefs.set(id,forKey:"registration");prefs.set(subject,forKey:"subject")
            s=connected;catalog=[]
        }
        guard var current=s else {throw MarginError("Continue with ChatGPT first.")}
        if current.expiry.timeIntervalSinceNow < 60 {
            let token=try await tokens(["grant_type":"refresh_token","client_id":current.client,"refresh_token":current.refresh,"resource":resource])
            current=try session(token,current.client,current.subject,current.email,current.idToken,current)
            try Vault.write(current)
        }
        if catalog.isEmpty {
            var req=URLRequest(url:URL(string:resource+"/models")!)
            req.setValue("Bearer "+current.access,forHTTPHeaderField:"Authorization")
            let result=try await requestJSON(req)
            catalog=(result["models"] as? [JSON] ?? []).filter{
                $0["visibility"] as? String=="list" && $0["slug"] is String && (($0["input_modalities"] as? [String])?.contains("image") ?? true)
            }
            guard let first=catalog.first?["slug"] as? String else {throw MarginError("This account has no available canvas model.")}
            if !catalog.contains(where:{$0["slug"] as? String==model}) {model=first}
        }
        switch action {
        case "selectModel":
            guard let pick=input["model"] as? String,catalog.contains(where:{$0["slug"] as? String==pick}) else {throw MarginError("Choose a model available on this account.")}
            model=pick
        case "ask":
            guard let image=input["image"] as? String,image.utf8.count<=12_000_000,image.hasPrefix("iVBORw0KGgo") else {throw MarginError("Share a smaller canvas view.")}
            let answer=try await ask(current,image,input["mode"] as? String ?? "default")
            return ["answer":answer]
        case "connect","status":break
        default:throw MarginError("Unknown notebook action.")
        }
        return info(current)
    }
    private func tokens(_ fields:[String:String]) async throws -> JSON {
        try await requestJSON(formRequest(URL(string:issuer+"/api/accounts/oauth/token")!,fields))
    }
    private func session(_ payload:JSON,_ client:String,_ sub:String,_ email:String,_ id:String,_ previous:Session?) throws -> Session {
        let scopes=(payload["scope"] as? String)?.split(separator:" ")
        guard scopes?.contains("chatgpt.tokens.use.direct") ?? (previous != nil),
              scopes?.contains("resource.invoke") ?? (previous != nil),
              let access=payload["access_token"] as? String,!access.isEmpty,let refresh=payload["refresh_token"] as? String,!refresh.isEmpty,
              let seconds=payload["expires_in"] as? Double,seconds>0 else {throw MarginError("ChatGPT plan usage was not granted. Review the plan permission during sign-in.")}
        return Session(client:client,subject:sub,email:email,idToken:id,access:access,refresh:refresh,expiry:Date().addingTimeInterval(seconds))
    }
    private func ask(_ s:Session,_ image:String,_ mode:String) async throws -> String {
        let content:[JSON]=[["type":"input_text","text":"Read the visible handwritten brainstorming board. Follow its request and the drawing format in the image footer. Return only your contribution."],["type":"input_image","image_url":"data:image/png;base64,"+image]]
        var body:JSON=["model":model,"store":false,"stream":true,"input":[["role":"user","content":content]]]
        if mode != "default" {
            let selected=catalog.first{$0["slug"] as? String==model}
            let levels=(selected?["supported_reasoning_levels"] as? [JSON] ?? []).compactMap{$0["effort"] as? String}
            let preferred=mode=="fast" ? ["low","minimal","none"] : ["high","xhigh","medium"]
            guard let effort=preferred.first(where:levels.contains) else {throw MarginError("This model does not advertise this reasoning speed. Choose Default or another model.")}
            body["reasoning"]=["effort":effort]
        }
        var req=URLRequest(url:URL(string:resource+"/responses")!)
        req.httpMethod="POST";req.setValue("Bearer "+s.access,forHTTPHeaderField:"Authorization")
        req.setValue("application/json",forHTTPHeaderField:"Content-Type");req.setValue("text/event-stream",forHTTPHeaderField:"Accept")
        req.httpBody=try JSONSerialization.data(withJSONObject:body)
        let (bytes,response)=try await network.bytes(for:req)
        guard let http=response as? HTTPURLResponse,http.statusCode==200 else {
            let status=(response as? HTTPURLResponse)?.statusCode ?? 0
            throw MarginError("ChatGPT could not answer (HTTP \(status)). Check plan access, model, and usage limits.")
        }
        var answer=""
        for try await line in bytes.lines where line.hasPrefix("data:") {
            let data=Data(line.dropFirst(5).trimmingCharacters(in:.whitespaces).utf8)
            guard let event=(try? JSONSerialization.jsonObject(with:data)) as? JSON else {continue}
            switch event["type"] as? String {
            case "response.output_text.delta": if answer.count<4200 {answer+=event["delta"] as? String ?? ""}
            case "response.completed":
                guard !answer.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else {throw MarginError("ChatGPT returned an empty reply.")}
                return String(answer.prefix(4000))
            case "response.failed","response.incomplete","error":throw MarginError("ChatGPT could not finish this reply. Your canvas is saved.")
            default:break
            }
        }
        throw MarginError("The reply stream ended early. Tap Send to retry.")
    }
}
