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

# Keep Media3 FFmpeg JNI bridge classes, libmpv JNI callbacks, WorkManager workers, and Room databases.
# Room 2.6's consumer rule keeps RoomDatabase subclasses without `<init>()`,
# which R8 full mode strips (breaking WorkManager's WorkDatabase_Impl at startup).
-keep class androidx.media3.decoder.ffmpeg.** { *; }
-keep class dev.jdtech.mpv.** { *; }
-keep class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}
-keep class * extends androidx.room.RoomDatabase {
    <init>();
}

# OkHttp optional platform integrations.
-dontwarn org.bouncycastle.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
-dontwarn okhttp3.internal.platform.**
