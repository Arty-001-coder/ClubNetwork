
import DatabaseConstructor from "better-sqlite3";
const db = new DatabaseConstructor('./src/data/database.db');
console.log("--- Device Identity ---");
console.log(db.prepare("SELECT * FROM device_identity").all());
