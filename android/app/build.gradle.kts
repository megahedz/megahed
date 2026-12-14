plugins {
    id("com.android.application")
}

android {
    namespace = "com.megahedz.portfolio"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.megahedz.portfolio"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            // Personal sideload build: signed with the build machine's debug key so no
            // signing secrets have to live in the repository or in CI.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = false
    }

    lint {
        abortOnError = false
    }
}
