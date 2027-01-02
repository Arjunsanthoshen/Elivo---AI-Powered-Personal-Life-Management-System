const { AndroidConfig, withGradleProperties } = require('expo/config-plugins');

const GRADLE_BUILD_OPTIMIZATIONS = Object.freeze({
  'org.gradle.caching': 'true',
  'org.gradle.parallel': 'true',
  'org.gradle.daemon': 'true',
});

/**
 * Idempotently configures safe Gradle build-time properties in android/gradle.properties.
 *
 * Intentionally avoids configureondemand (can break React Native / Expo autolinking)
 * and hardcoded JVM heap limits (keeps builds safe across local machines and EAS workers).
 */
function ensureGradleBuildOptimizations(gradleProperties) {
  let updated = gradleProperties;
  for (const [key, value] of Object.entries(GRADLE_BUILD_OPTIMIZATIONS)) {
    updated = AndroidConfig.BuildProperties.updateAndroidBuildProperty(updated, key, value);
  }
  return updated;
}

function withAndroidBuildOptimizations(config) {
  return withGradleProperties(config, modConfig => {
    modConfig.modResults = ensureGradleBuildOptimizations(modConfig.modResults);
    return modConfig;
  });
}

module.exports = withAndroidBuildOptimizations;
module.exports.ensureGradleBuildOptimizations = ensureGradleBuildOptimizations;
module.exports.GRADLE_BUILD_OPTIMIZATIONS = GRADLE_BUILD_OPTIMIZATIONS;
