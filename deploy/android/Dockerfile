# The Android build toolchain, so his server never needs an SDK of its own.
# One image, then every build is just a container run against the checked-out source.
FROM eclipse-temurin:17-jdk-jammy
RUN apt-get update && apt-get install -y --no-install-recommends curl unzip zip ca-certificates \
 && rm -rf /var/lib/apt/lists/*
ENV ANDROID_SDK_ROOT=/opt/android-sdk
RUN mkdir -p "$ANDROID_SDK_ROOT/cmdline-tools" && cd /tmp \
 && curl -fsSL -o tools.zip https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip \
 && unzip -q tools.zip -d "$ANDROID_SDK_ROOT/cmdline-tools" \
 && mv "$ANDROID_SDK_ROOT/cmdline-tools/cmdline-tools" "$ANDROID_SDK_ROOT/cmdline-tools/latest" \
 && rm tools.zip \
 && yes | "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/sdkmanager" --licenses >/dev/null \
 && "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/sdkmanager" "platforms;android-34" "build-tools;34.0.0" >/dev/null
ENV PATH="$PATH:$ANDROID_SDK_ROOT/cmdline-tools/latest/bin:$ANDROID_SDK_ROOT/build-tools/34.0.0"

# libVLC (org.videolan.android:libvlc-all): بيتحمّل وقت بناء الصورة، بنسخة مثبّتة ومتحقّق من بصمتها.
# من جواه بناخد classes.jar و lib/arm64-v8a/*.so (الميديا بتتفتح في مشغّل أصلي، مش في WebView).
# الأندرويد بس اللي بيلعب، فمفيش Gradle ومفيش AAR plugin: بنفك الملف وبنحط اللي محتاجه البناء.
ENV VLC_HOME=/opt/vlc \
    VLC_VERSION=3.7.8 \
    VLC_SHA1=fc6f64f07720ed2fe3d69e955ad20afe81c85e0b
RUN mkdir -p "$VLC_HOME" && cd /tmp \
 && curl -fsSL -o libvlc.aar "https://repo1.maven.org/maven2/org/videolan/android/libvlc-all/${VLC_VERSION}/libvlc-all-${VLC_VERSION}.aar" \
 && echo "${VLC_SHA1}  libvlc.aar" | sha1sum -c - \
 && unzip -q libvlc.aar -d "$VLC_HOME" \
 && rm libvlc.aar \
 && mkdir -p "$VLC_HOME/lib" && mv "$VLC_HOME/jni/arm64-v8a" "$VLC_HOME/lib/" && rmdir "$VLC_HOME/jni" 2>/dev/null || true
# اللي بيتحط في الـAPK: المكاتب الأصلية (arm64 بس) والـassets اللي libVLC بيدوّر عليها
RUN ls -l "$VLC_HOME/classes.jar" "$VLC_HOME/lib/arm64-v8a" | head
WORKDIR /src
CMD ["bash", "android/build.sh"]
