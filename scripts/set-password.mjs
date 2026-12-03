// Give the account that came from the ittracks desktop app a username and a password, so a server
// can sign it in. The desktop app has no sign-in, so its data carries no password; running this on
// the server's own machine is the proof that it is yours.
//
//   node scripts/set-password.mjs [--db path]
//   In Docker:  docker compose exec ittracks node scripts/set-password.mjs
//
// It asks for a username and a password (not shown as you type) and changes only an account that
// has no password yet.
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import Database from "better-sqlite3";
import { hash } from "@node-rs/argon2";

const { values: args } = parseArgs({ options: { db: { type: "string" } } });
const dbPath = args.db ?? process.env.DATABASE_PATH ?? "./data/ittracks.db";
const db = new Database(dbPath, { fileMustExist: true });

const row = db
  .prepare("select id, username from account where password_hash not like '$argon2%' order by created_at limit 1")
  .get();
if (!row) {
  console.log("Every account here already has a password. Nothing was changed.");
  process.exit(0);
}

/** One line from the terminal; with `hidden`, what is typed is not shown. */
function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => rl.output.write(s.includes(question) ? s : "");
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer);
    });
  });
}

const username = (await ask("Username: ")).trim();
if (!username) {
  console.error("Choose a username. Nothing was changed.");
  process.exit(1);
}
const taken = db.prepare("select 1 from account where username = ? and id <> ?").get(username, row.id);
if (taken) {
  console.error(`The username ${username} is taken. Nothing was changed.`);
  process.exit(1);
}
const password = await ask("Password (at least 8 characters): ", true);
if (password.length < 8) {
  console.error("Use a password of at least 8 characters. Nothing was changed.");
  process.exit(1);
}
const again = await ask("The same password again: ", true);
if (again !== password) {
  console.error("The two passwords differ. Nothing was changed.");
  process.exit(1);
}
db.prepare("update account set username = ?, password_hash = ? where id = ?").run(username, await hash(password), row.id);
db.close();
console.log(`Done. Sign in as ${username}.`);
