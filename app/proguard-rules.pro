# AYUVDWAR Healthcare (NityaAyu.co.in) — ProGuard / R8 Rules
# Keep Room database, entities, DAOs, BroadcastReceivers, FileProvider, and remote DTOs intact.

-keep class * extends androidx.room.RoomDatabase
-keep @androidx.room.Entity class *
-keep @androidx.room.Dao class *
-keepclassmembers class com.example.data.local.entity.** { *; }
-keep class com.example.notification.MedicineAlarmReceiver
-keep class com.example.notification.BootAndRescheduleReceiver
-keep class androidx.core.content.FileProvider { *; }

# Preserve remote data models, repositories, and release signing audit metadata
-keep class com.example.model.** { *; }
-keep class com.example.data.remote.** { *; }
-keep class com.example.security.ReleaseSigningAudit** { *; }
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
