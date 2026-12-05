# Keep kotlinx.serialization generated serializers and Companion objects.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class dev.matinee.**$$serializer { *; }
-keepclassmembers class dev.matinee.** {
    *** Companion;
}
-keepclasseswithmembers class dev.matinee.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# Keep Media3 FFmpeg JNI bridge classes and WorkManager workers.
-keep class org.jellyfin.media3.decoder.ffmpeg.** { *; }
-keep class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}

# OkHttp optional platform integrations.
-dontwarn org.bouncycastle.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
-dontwarn okhttp3.internal.platform.**
