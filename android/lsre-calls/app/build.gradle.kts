plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.luxesignature.lsrecalls"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.luxesignature.lsrecalls"
        minSdk = 26
        targetSdk = 35
        versionCode = 10
        versionName = "1.9"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            // Signed with the LSRE Calls key in LSRE_KEYSTORE (the GitHub workflow has it). Phones only install
            // updates signed with the same key, so a release build without it stops; -PtestBuild signs with the
            // debug key for a local check (never publish that APK).
            signingConfig = System.getenv("LSRE_KEYSTORE")?.let { path ->
                signingConfigs.create("lsre") {
                    storeFile = file(path)
                    storePassword = System.getenv("LSRE_KEYSTORE_PASSWORD")
                    keyAlias = System.getenv("LSRE_KEY_ALIAS") ?: "lsre-calls"
                    keyPassword = System.getenv("LSRE_KEY_PASSWORD") ?: System.getenv("LSRE_KEYSTORE_PASSWORD")
                }
            } ?: signingConfigs.getByName("debug").also {
                gradle.taskGraph.whenReady {
                    if (hasTask(":app:assembleRelease") && !project.hasProperty("testBuild")) {
                        throw GradleException("LSRE_KEYSTORE is not set: release builds must use the LSRE Calls key (or pass -PtestBuild for a local check).")
                    }
                }
            }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.work:work-runtime-ktx:2.10.5")
    implementation("androidx.documentfile:documentfile:1.1.0")
}
