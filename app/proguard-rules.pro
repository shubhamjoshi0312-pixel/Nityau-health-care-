# NityaAyu Healthcare — ProGuard / R8 Rules
# Note: isMinifyEnabled remains false until full device-level R8 regression testing is executed.
# Keep Room database, entities, and DAOs intact when R8 minification is enabled in the future.

-keep class * extends androidx.room.RoomDatabase
-keep @androidx.room.Entity class *
-keep @androidx.room.Dao class *
-keepclassmembers class com.example.data.local.entity.** { *; }
-keep class com.example.notification.MedicineAlarmReceiver
-keep class com.example.notification.BootAndRescheduleReceiver

# Preserve additive remote data models, repositories, and release signing audit metadata
-keep class com.example.model.** { *; }
-keep class com.example.data.remote.** { *; }
-keep class com.example.security.ReleaseSigningAudit** { *; }

