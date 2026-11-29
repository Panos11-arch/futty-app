package app.futty.declaredagerange

import com.google.android.play.agesignals.*
import com.google.android.play.agesignals.model.*
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Google Play Age Signals (0.0.6, beta): asks Play for access (Play may show
// its own prompt), then reads the age range. Always resolves; never rejects,
// so a missing Play Store or an unsupported device can't block anything.
// The age gates are iOS-only: Play returns its own ranges (0-12, 13-15,
// 16-17, 18+).
class FuttyDeclaredAgeRangeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FuttyDeclaredAgeRange")

    AsyncFunction("requestAgeRange") { _: List<Int>, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve(unavailable("no_activity"))
        return@AsyncFunction
      }
      val manager = try {
        AgeSignalsManagerFactory.create(activity.applicationContext)
      } catch (e: Throwable) {
        promise.resolve(unavailable("play_unavailable"))
        return@AsyncFunction
      }
      try {
        manager.requestAgeSignalsAccess(AgeSignalsAccessRequest.builder().setActivity(activity).build())
          .addOnSuccessListener { access ->
            if (access.ageSignalsStatus() != AgeSignalsStatus.SHARED) {
              promise.resolve(mapOf("status" to "declined"))
              return@addOnSuccessListener
            }
            manager.checkAgeSignals(AgeSignalsRequest.builder().build())
              .addOnSuccessListener { result ->
                val lower: Int? = result.ageLower()
                val upper: Int? = result.ageUpper()
                if (lower == null && upper == null) {
                  promise.resolve(mapOf("status" to "declined"))
                } else {
                  promise.resolve(mapOf("status" to "shared", "lower" to lower, "upper" to upper))
                }
              }
              .addOnFailureListener { promise.resolve(unavailable("play_error")) }
          }
          .addOnFailureListener { promise.resolve(unavailable("play_error")) }
      } catch (e: Throwable) {
        promise.resolve(unavailable("play_error"))
      }
    }.runOnQueue(Queues.MAIN)
  }

  private fun unavailable(reason: String) = mapOf("status" to "unavailable", "reason" to reason)
}
