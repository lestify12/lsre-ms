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
        versionCode = 6
        versionName = "1.5"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            // Signed with the key in LSRE_KEYSTORE when it is set; otherwise with the debug key (test builds).
            signingConfig = System.getenv("LSRE_KEYSTORE")?.let { path ->
                signingConfigs.create("lsre") {
                    storeFile = file(path)
                    storePassword = System.getenv("LSRE_KEYSTORE_PASSWORD")
                    keyAlias = System.getenv("LSRE_KEY_ALIAS") ?: "lsre-calls"
                    keyPassword = System.getenv("LSRE_KEY_PASSWORD") ?: System.getenv("LSRE_KEYSTORE_PASSWORD")
                }
            } ?: signingConfigs.getByName("debug")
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
