import XCTest

final class NotebookUITests: XCTestCase {
    func testNotebookOpensWithNativePlanSettings() throws {
        let app = XCUIApplication()
        app.launch()
        let send = app.webViews.buttons["Send"]
        XCTAssertTrue(send.waitForExistence(timeout: 45), "The bundled notebook should open with Send available.")
        XCTAssertTrue(send.isEnabled)
        app.webViews.buttons["Connection settings"].tap()
        let connect = app.webViews.buttons["Continue with ChatGPT"]
        XCTAssertTrue(connect.waitForExistence(timeout: 10), "The installed app should offer on-device plan authorization.")
        XCTAssertFalse(app.webViews.buttons["Pair bridge"].exists)
    }
}
