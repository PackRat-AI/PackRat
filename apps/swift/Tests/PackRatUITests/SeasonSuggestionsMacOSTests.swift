import XCTest

#if os(macOS)
/// macOS variant of `SeasonSuggestionsTests`. Season Suggestions is reached
/// from the Home dashboard tile and pushed onto Home's navigation stack.
final class SeasonSuggestionsMacOSTests: AppUITestCase {

    func testOpenSeasonSuggestionsFromHome() {
        goToSidebar("Home")

        let tile = app.buttons["home_action_seasonsuggestions"]
        guard tile.waitForExistence(timeout: 8) else {
            XCTFail("Season Suggestions tile not found on Home")
            return
        }
        tile.click()

        XCTAssertTrue(
            app.staticTexts["Season Suggestions"].waitForExistence(timeout: 5)
            || app.staticTexts["Sign In for Season Suggestions"].waitForExistence(timeout: 5),
            "Season Suggestions screen must appear"
        )
    }

    func testDestinationSearchLeadsWithCurrentLocation() {
        goToSidebar("Home")

        let tile = app.buttons["home_action_seasonsuggestions"]
        guard tile.waitForExistence(timeout: 8) else { return }
        tile.click()

        let currentLocation = app.buttons["season_suggestions_current_location"]
        XCTAssertTrue(
            currentLocation.waitForExistence(timeout: 5)
            || app.staticTexts["Sign In for Season Suggestions"].waitForExistence(timeout: 3),
            "The destination search must offer Current Location"
        )
        if currentLocation.exists {
            XCTAssertTrue(app.textFields["sheet_search_field"].exists, "The destination search field must be visible")
        }
    }

    func testGetSuggestionsReturnsDeterministicResults() {
        goToSidebar("Home")

        let tile = app.buttons["home_action_seasonsuggestions"]
        guard tile.waitForExistence(timeout: 8) else {
            XCTFail("Season Suggestions tile not found on Home")
            return
        }
        tile.click()

        let searchField = app.textFields["sheet_search_field"]
        waitFor(searchField, timeout: 5, message: "Season Suggestions destination search must be visible")
        searchField.click()
        searchField.typeText("Yosemite" + XCUIKeyboardKey.return.rawValue)

        XCTAssertTrue(
            app.descendants(matching: .any)["season_suggestions_results"].waitForExistence(timeout: 20)
            || app.staticTexts["Shoulder Season Overnight"].waitForExistence(timeout: 2),
            "Season Suggestions must render deterministic E2E results"
        )
    }

    func testSuggestionOpensDetailWithCreatePack() {
        goToSidebar("Home")

        let tile = app.buttons["home_action_seasonsuggestions"]
        guard tile.waitForExistence(timeout: 8) else {
            XCTFail("Season Suggestions tile not found on Home")
            return
        }
        tile.click()

        let searchField = app.textFields["sheet_search_field"]
        waitFor(searchField, timeout: 5, message: "Season Suggestions destination search must be visible")
        searchField.click()
        searchField.typeText("Yosemite" + XCUIKeyboardKey.return.rawValue)

        let row = app.buttons["season_suggestion_row"].firstMatch
        waitFor(row, timeout: 20, message: "A suggestion row must appear")
        row.click()

        XCTAssertTrue(
            app.buttons["season_suggestion_create_pack"].waitForExistence(timeout: 5),
            "A suggestion's own screen must offer Create Pack"
        )
    }
}
#endif
