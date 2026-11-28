import ExpoModulesCore
import UIKit
#if canImport(DeclaredAgeRange)
import DeclaredAgeRange
#endif

// Apple's Declared Age Range (iOS 26+): shows Apple's own sheet asking the
// person to share their age range, then returns it. On older iOS, or when
// Apple can't answer, it resolves "unavailable"; it never throws to JS.
public class FuttyDeclaredAgeRangeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FuttyDeclaredAgeRange")

    AsyncFunction("requestAgeRange") { (gates: [Int]) async -> [String: Any] in
      #if canImport(DeclaredAgeRange)
      if #available(iOS 26.0, *) {
        return await Self.request(gates: gates, appContext: self.appContext)
      }
      #endif
      return ["status": "unavailable", "reason": "ios_before_26"]
    }
  }

  #if canImport(DeclaredAgeRange)
  @available(iOS 26.0, *)
  @MainActor
  private static func request(gates: [Int], appContext: AppContext?) async -> [String: Any] {
    guard let first = gates.first else {
      return ["status": "unavailable", "reason": "no_gates"]
    }
    guard let controller = appContext?.utilities?.currentViewController() else {
      return ["status": "unavailable", "reason": "no_view_controller"]
    }
    let second: Int? = gates.count > 1 ? gates[1] : nil
    let third: Int? = gates.count > 2 ? gates[2] : nil
    do {
      let response = try await AgeRangeService.shared.requestAgeRange(
        ageGates: first, second, third, in: controller
      )
      switch response {
      case .sharing(let range):
        var result: [String: Any] = ["status": "shared", "lower": NSNull(), "upper": NSNull()]
        if let lower = range.lowerBound { result["lower"] = lower }
        if let upper = range.upperBound { result["upper"] = upper }
        return result
      default:
        return ["status": "declined"]
      }
    } catch {
      return ["status": "unavailable", "reason": "apple_error"]
    }
  }
  #endif
}
