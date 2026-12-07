import Foundation
import Security
import CryptoKit

struct MarginError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}
struct Session: Codable {
    let client, subject, email, idToken, access, refresh: String
    let expiry: Date
}
enum Vault {
    static let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "Margin.ChatGPT",
        kSecAttrAccount as String: "current"
    ]
    static func read() throws -> Session? {
        var q = query
        q[kSecReturnData as String] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let bytes = item as? Data else { throw MarginError("Unlock the iPad to read your ChatGPT connection.") }
        return try JSONDecoder().decode(Session.self, from: bytes)
    }
    static func write(_ session: Session) throws {
        let data = try JSONEncoder().encode(session)
        var status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var q = query
            q[kSecValueData as String] = data
            q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            status = SecItemAdd(q as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw MarginError("Could not save your ChatGPT connection in Keychain.") }
    }
    static func clear() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw MarginError("Could not remove the account from Keychain.") }
    }
}
extension Data {
    var url64: String { base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "") }
    init?(url64: String) {
        let b64 = url64.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        self.init(base64Encoded: b64 + String(repeating: "=", count: (4-b64.count%4)%4))
    }
}
func randomValue() throws -> String {
    var bytes = [UInt8](repeating: 0, count: 32)
    guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { throw MarginError("Could not start secure sign-in.") }
    return Data(bytes).url64
}
typealias JSON = [String: Any]
let issuer = "https://auth.openai.com"
let resource = "https://api.openai.com/v1"
let network: URLSession = {
    let config = URLSessionConfiguration.ephemeral
    config.httpShouldSetCookies = false
    config.urlCache = nil
    config.timeoutIntervalForRequest = 180
    return URLSession(configuration: config)
}()
func requestJSON(_ req: URLRequest) async throws -> JSON {
    let (data, response) = try await network.data(for: req)
    let obj = (try? JSONSerialization.jsonObject(with: data)) as? JSON ?? [:]
    guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let code = obj["error"] as? String ?? (obj["error"] as? JSON)?["code"] as? String
        if code == "invalid_grant" { throw MarginError("ChatGPT sign-in has expired. Sign in again in Connection settings.") }
        throw MarginError("ChatGPT request failed (HTTP \(status)). Check account access and try again.")
    }
    return obj
}
func formRequest(_ url: URL, _ values: [String:String]) -> URLRequest {
    let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))
    var req = URLRequest(url: url)
    req.httpMethod = "POST"
    req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
    req.httpBody = Data(values.sorted { $0.key < $1.key }.map { $0.key+"="+($0.value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "") }.joined(separator:"&").utf8)
    return req
}
func providerURL(_ raw: Any?) throws -> URL {
    guard let s = raw as? String, let u = URL(string:s), u.scheme == "https", u.host == "auth.openai.com", u.user == nil, u.password == nil, u.port == nil else { throw MarginError("Invalid OpenAI authorization metadata.") }
    return u
}
// DER RSAPublicKey (PKCS #1) from the RSA modulus and exponent in the issuer's JWKS.
private func der(_ tag: UInt8, _ body: Data) -> Data {
    var length = body.count
    var bytes = [UInt8]()
    if length < 128 { bytes = [UInt8(length)] }
    else {
        while length > 0 { bytes.insert(UInt8(length & 255), at:0); length >>= 8 }
        bytes.insert(128 | UInt8(bytes.count), at:0)
    }
    return Data([tag]+bytes)+body
}
func verifyIdentity(_ jwt: String, client: String, nonce: String) async throws -> (String,String) {
    let invalid = MarginError("ChatGPT identity could not be verified. Start sign-in again.")
    let parts = jwt.components(separatedBy:".")
    guard parts.count == 3, let h = Data(url64:parts[0]), let b = Data(url64:parts[1]), let sig = Data(url64:parts[2]),
          let header = try JSONSerialization.jsonObject(with:h) as? JSON, header["alg"] as? String == "RS256",
          let kid = header["kid"] as? String, let claims = try JSONSerialization.jsonObject(with:b) as? JSON else { throw invalid }
    let discovery = try await requestJSON(URLRequest(url:URL(string:issuer+"/.well-known/openid-configuration")!))
    guard discovery["issuer"] as? String == issuer else { throw invalid }
    let keys = try await requestJSON(URLRequest(url:try providerURL(discovery["jwks_uri"])))
    guard let jwk = (keys["keys"] as? [JSON])?.first(where: { $0["kid"] as? String == kid && $0["kty"] as? String == "RSA" }),
          let n = Data(url64:jwk["n"] as? String ?? ""), n.count >= 256, let e = Data(url64:jwk["e"] as? String ?? ""), !e.isEmpty else { throw invalid }
    func integer(_ data: Data) -> Data { der(2,(data.first! >= 128 ? Data([0]) : Data())+data) }
    let encoded = der(48,integer(n)+integer(e))
    let attrs = [kSecAttrKeyType as String:kSecAttrKeyTypeRSA,kSecAttrKeyClass as String:kSecAttrKeyClassPublic]
    guard let key = SecKeyCreateWithData(encoded as CFData,attrs as CFDictionary,nil),
          SecKeyVerifySignature(key,.rsaSignatureMessagePKCS1v15SHA256,Data((parts[0]+"."+parts[1]).utf8) as CFData,sig as CFData,nil) else { throw invalid }
    let aud = claims["aud"] as? [String] ?? [claims["aud"] as? String ?? ""]
    guard claims["iss"] as? String == issuer, aud.contains(client), (aud.count == 1 || claims["azp"] as? String == client),
          let exp = claims["exp"] as? Double, exp > Date().timeIntervalSince1970, claims["nonce"] as? String == nonce,
          let subject = claims["sub"] as? String, !subject.isEmpty else { throw invalid }
    return (subject,claims["email"] as? String ?? "Connected account")
}
