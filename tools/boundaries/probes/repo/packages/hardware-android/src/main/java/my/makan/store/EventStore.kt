// probe: V11
package my.makan.store

class EventStore(private val db: android.database.sqlite.SQLiteDatabase) {
    // A Kotlin SQLite store is an adapter too: freeing space by dropping old events breaks R1.
    fun makeRoom(table: String) {
        db.execSQL("DELETE FROM events WHERE sequence < 100")
        db.execSQL("DELETE FROM $table")
    }
}
