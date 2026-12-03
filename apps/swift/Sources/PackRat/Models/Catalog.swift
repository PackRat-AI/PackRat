import Foundation

// MARK: - CatalogItem extensions (struct defined in Generated.swift)

extension CatalogItem {
    var primaryImage: String? { images?.first }
    var displayName: String { name }
    var displayBrand: String? { brand?.nilIfEmpty }

    /// The item's own stored weight and unit, unconverted.
    ///
    /// Prefer `displayWeight(in:)` for UI so the app-wide preference applies.
    var displayWeight: String {
        guard let weight, weight > 0, let weightUnit else { return "" }
        return String(format: "%.0f %@", weight, weightUnit.rawValue)
    }

    /// The item's weight converted into the user's preferred unit.
    func displayWeight(in unit: AppWeightUnit) -> String {
        guard let weight, weight > 0, let weightUnit else { return "" }
        return unit.display(weight, from: weightUnit)
    }

    var displayPrice: String? {
        guard let p = price, p > 0 else { return nil }
        return String(format: "$%.2f", p)
    }

    var isInStock: Bool { availability != "out_of_stock" }
}

// MARK: - Search response with flexible decoding
// The search endpoint may return {items, page, limit, total} or a plain array.

struct CatalogSearchResponse: Decodable, Sendable {
    let items: [CatalogItem]
    let total: Int?
    let page: Int?
    let limit: Int?

    private enum CodingKeys: String, CodingKey {
        case items
        case total
        case totalCount
        case page
        case limit
    }

    init(from decoder: Decoder) throws {
        if let container = try? decoder.container(keyedBy: CodingKeys.self) {
            items = (try? container.decode([CatalogItem].self, forKey: .items)) ?? []
            total = (try? container.decodeIfPresent(Int.self, forKey: .total))
                ?? (try? container.decodeIfPresent(Int.self, forKey: .totalCount))
            page  = try? container.decodeIfPresent(Int.self, forKey: .page)
            limit = try? container.decodeIfPresent(Int.self, forKey: .limit)
        } else if let arr = try? [CatalogItem](from: decoder) {
            items = arr; total = arr.count; page = nil; limit = nil
        } else {
            items = []; total = nil; page = nil; limit = nil
        }
    }
}

private extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}

// MARK: - Category display names

extension String {
    /// Title-cases a raw catalog category for display.
    ///
    /// Catalog categories are scraped and arrive with HTML entities intact
    /// ("hike &amp; camp"). Plain `.capitalized` would render that as
    /// "Hike &Amp; Camp", so decode the handful of entities that actually occur
    /// before capitalizing. Full HTML parsing via NSAttributedString is not an
    /// option here — it must run on the main thread and is far too slow for a
    /// list of chips.
    var catalogCategoryDisplayName: String {
        let decoded = replacingOccurrences(of: "&amp;", with: "&")
            .replacingOccurrences(of: "&quot;", with: "\"")
            .replacingOccurrences(of: "&#39;", with: "'")
            .replacingOccurrences(of: "&apos;", with: "'")
            .replacingOccurrences(of: "&nbsp;", with: " ")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
        // Capitalize per word so "&" and other separators survive intact.
        return decoded
            .split(separator: " ", omittingEmptySubsequences: true)
            .map { word in
                // Leave symbols and already-uppercase acronyms alone.
                word.contains(where: \.isLetter) && word != word.uppercased()
                    ? word.capitalized
                    : String(word)
            }
            .joined(separator: " ")
    }
}

// MARK: - Product page details
// The extra fields GET /api/catalog/:id returns (CatalogItemSchema in
// packages/schemas/src/catalog.ts). Decoded apart from `CatalogItem`, and
// leniently, so a malformed review or spec can never break the product lists
// that decode `CatalogItem` by the hundred.

struct CatalogLink: Decodable, Hashable, Sendable {
    let title: String
    let url: String
}

struct CatalogVariant: Decodable, Hashable, Sendable {
    let attribute: String
    let values: [String]
}

struct CatalogReview: Decodable, Hashable, Sendable {
    let userName: String?
    let rating: Double
    let title: String?
    let text: String?
    let date: String?
    let recommends: Bool?
    let verified: Bool?
}

struct CatalogAnswer: Decodable, Hashable, Sendable {
    let a: String
    let date: String?
    let user: String?
}

struct CatalogQuestion: Decodable, Hashable, Sendable {
    let question: String
    let user: String?
    let date: String?
    let answers: [CatalogAnswer]

    init(question: String, user: String? = nil, date: String? = nil, answers: [CatalogAnswer] = []) {
        self.question = question
        self.user = user
        self.date = date
        self.answers = answers
    }

    init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        question = try c.decode(String.self, forKey: .question)
        user = try? c.decodeIfPresent(String.self, forKey: .user)
        date = try? c.decodeIfPresent(String.self, forKey: .date)
        answers = (try? c.decodeIfPresent(LossyArray<CatalogAnswer>.self, forKey: .answers))?.elements ?? []
    }

    private enum CodingKeys: String, CodingKey { case question, user, date, answers }
}

struct CatalogFAQ: Decodable, Hashable, Sendable {
    let question: String
    let answer: String
}

struct CatalogSpec: Hashable, Sendable {
    let name: String
    let value: String
}

struct CatalogItemDetails: Decodable, Sendable {
    let item: CatalogItem
    let specs: [CatalogSpec]
    let links: [CatalogLink]
    let reviews: [CatalogReview]
    let questions: [CatalogQuestion]
    let faqs: [CatalogFAQ]
    let variants: [CatalogVariant]
    /// Live pack entries across PackRat that carry this product.
    let usageCount: Int
    let material: String?
    let currency: String?
    let condition: String?

    init(item: CatalogItem) {
        self.item = item
        specs = []
        links = []
        reviews = []
        questions = []
        faqs = []
        variants = []
        usageCount = 0
        material = nil
        currency = nil
        condition = nil
    }

    init(from decoder: any Decoder) throws {
        item = try CatalogItem(from: decoder)
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let techs = (try? c.decodeIfPresent([String: LossyScalar].self, forKey: .techs)) ?? [:]
        specs = techs.compactMap { key, value in
            value.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                ? nil : CatalogSpec(name: key, value: value.text)
        }
        .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        links = (try? c.decodeIfPresent(LossyArray<CatalogLink>.self, forKey: .links))?.elements ?? []
        reviews = (try? c.decodeIfPresent(LossyArray<CatalogReview>.self, forKey: .reviews))?.elements ?? []
        questions = (try? c.decodeIfPresent(LossyArray<CatalogQuestion>.self, forKey: .qas))?.elements ?? []
        faqs = (try? c.decodeIfPresent(LossyArray<CatalogFAQ>.self, forKey: .faqs))?.elements ?? []
        variants = ((try? c.decodeIfPresent(LossyArray<CatalogVariant>.self, forKey: .variants))?.elements ?? [])
            .filter { !$0.values.isEmpty }
        usageCount = (try? c.decodeIfPresent(Int.self, forKey: .usageCount)) ?? 0
        material = try? c.decodeIfPresent(String.self, forKey: .material)
        currency = try? c.decodeIfPresent(String.self, forKey: .currency)
        condition = try? c.decodeIfPresent(String.self, forKey: .condition)
    }

    private enum CodingKeys: String, CodingKey {
        case techs, links, reviews, qas, faqs, variants, usageCount, material, currency, condition
    }

    /// The price in the product's own currency.
    var displayPrice: String? {
        guard let price = item.price, price > 0 else { return nil }
        return price.formatted(.currency(code: currency?.trimmedNonEmpty ?? "USD"))
    }
}

/// Decodes an array, dropping elements that don't fit instead of failing.
struct LossyArray<Element: Decodable>: Decodable {
    let elements: [Element]

    init(from decoder: any Decoder) throws {
        var container = try decoder.unkeyedContainer()
        var result: [Element] = []
        while !container.isAtEnd {
            if let element = try? container.decode(Element.self) {
                result.append(element)
            } else {
                _ = try? container.decode(Skip.self)
            }
        }
        elements = result
    }

    /// Accepts any element without reading it, so the cursor moves past one
    /// that didn't decode.
    private struct Skip: Decodable {
        init(from decoder: any Decoder) throws {}
    }
}

/// A spec value that may arrive as text, a number or a flag.
struct LossyScalar: Decodable {
    let text: String

    init(from decoder: any Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let string = try? c.decode(String.self) {
            text = string
        } else if let number = try? c.decode(Double.self) {
            text = number.formatted()
        } else if let flag = try? c.decode(Bool.self) {
            text = flag ? "Yes" : "No"
        } else {
            text = ""
        }
    }
}
