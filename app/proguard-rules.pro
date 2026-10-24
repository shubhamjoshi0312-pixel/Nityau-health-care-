# NityaAyu Healthcare — ProGuard / R8 Rules
# Note: isMinifyEnabled remains false until full device-level R8 regression testing is executed.
# Keep Room database, entities, and DAOs intact when R8 minification is enabled in the future.

-keep class * extends androidx.room.RoomDatabase
-keep @androidx.room.Entity class *
-keep @androidx.room.Dao class *
-keepclassmembers class com.example.data.local.entity.** { *; }
-keep class com.example.notification.MedicineAlarmReceiver
-keep class com.example.notification.BootAndRescheduleReceiver
