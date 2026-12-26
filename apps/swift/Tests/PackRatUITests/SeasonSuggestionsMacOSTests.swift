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

    func testSeasonSuggestionsHasLocationField() {
        goToSidebar("Home")

        let tile = app.buttons["home_action_seasonsuggestions"]
        guard tile.waitForExistence(timeout: 8) else { return }
        tile.click()

        XCTAssertTrue(
            app.textFields["e.g. Yosemite, Pacific Crest Trail…"].waitForExistence(timeout: 5)
            || app.staticTexts["Destination"].waitForExistence(timeout: 3)
            || app.staticTexts["Sign In for Season Suggestions"].waitForExistence(timeout: 3),
            "Location prompt must appear"
        )
    }

    func testGetSuggestionsButtonDisabledWithEmptyLocation() {
        goToSidebar("Home")

        let tile = app.buttons["home_action_seasonsuggestions"]
        guard tile.waitForExistence(timeout: 8) else { return }
        tile.click()

        let getButton = app.buttons["Get Suggestions"]
        if getButton.waitForExistence(timeout: 5) {
            XCTAssertFalse(getButton.isEnabled, "Get Suggestions must be disabled until location is entered")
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

        let locationField = app.textFields["season_suggestions_location"]
        waitFor(locationField, timeout: 5, message: "Season Suggestions location field must be visible")
        locationField.click()
        locationField.typeText("Yosemite")

        let getButton = app.buttons["season_suggestions_submit"]
        waitFor(getButton, timeout: 5)
        XCTAssertTrue(getButton.isEnabled, "Get Suggestions must enable when location is entered")
        getButton.click()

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

        let locationField = app.textFields["season_suggestions_location"]
        waitFor(locationField, timeout: 5, message: "Season Suggestions location field must be visible")
        locationField.click()
        locationField.typeText("Yosemite")
        app.buttons["season_suggestions_submit"].click()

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
