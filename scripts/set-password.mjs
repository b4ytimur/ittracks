// Set a password from the server's own machine: running this there is the proof that the data is yours.
//
// Without --reset, it gives the account that came from the ittracks desktop app a username and a
// password, so a server can sign it in. The desktop app has no sign-in, so its data carries no
// password. It changes only an account that has no password yet.
//
// With --reset <username>, it sets a new password for that account, for a forgotten one. Every
// device signed in as that account is signed out, and signs in again with the new password.
//
//   node scripts/set-password.mjs [--db path]
//   node scripts/set-password.mjs --reset <username> [--db path]
//   In Docker:  docker compose exec ittracks node scripts/set-password.mjs --reset <username>
//
// It asks for the password twice, not shown as you type. Where there is no terminal to ask in, put
// the new password in the ITTRACKS_NEW_PASSWORD environment variable instead. The password is never
// printed or logged.
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import Database from "better-sqlite3";
import { hash } from "@node-rs/argon2";

const { values: args } = parseArgs({ options: { db: { type: "string" }, reset: { type: "string" } } });
const dbPath = args.db ?? process.env.DATABASE_PATH ?? "./data/ittracks.db";
const db = new Database(dbPath, { fileMustExist: true });

/** Stop with a sentence that says what to do; nothing was changed. */
function stop(line) {
  console.error(`${line} Nothing was changed.`);
  db.close();
  process.exit(1);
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

/** The new password: from ITTRACKS_NEW_PASSWORD, or asked twice on the terminal. */
async function newPassword() {
  const given = process.env.ITTRACKS_NEW_PASSWORD;
  if (given !== undefined) {
    if (given.length < 8) stop("Use a password of at least 8 characters in ITTRACKS_NEW_PASSWORD.");
    return given;
  }
  if (!process.stdin.isTTY) stop("There is no terminal to ask in. Run it in a terminal (docker compose exec gives one), or put the new password in ITTRACKS_NEW_PASSWORD.");
  const password = await ask("New password (at least 8 characters): ", true);
  if (password.length < 8) stop("Use a password of at least 8 characters.");
  const again = await ask("The same password again: ", true);
  if (again !== password) stop("The two passwords differ.");
  return password;
}

if (args.reset !== undefined) {
  const username = args.reset.trim();
  if (!username) stop("Name the account after --reset, as it signs in.");
  const row = db.prepare("select id, username from account where username = ?").get(username);
  if (!row) {
    const names = db.prepare("select username from account order by created_at").all().map((r) => r.username);
    stop(`There is no account called ${username} here.${names.length ? ` The accounts here: ${names.join(", ")}.` : ""}`);
  }
  const password = await newPassword();
  const passwordHash = await hash(password);
  const signedOut = db.transaction(() => {
    db.prepare("update account set password_hash = ? where id = ?").run(passwordHash, row.id);
    return db.prepare("delete from auth_session where account_id = ?").run(row.id).changes;
  })();
  db.close();
  const devices = signedOut === 1 ? "the one device" : `the ${signedOut} devices`;
  console.log(`Done. ${row.username} has a new password.${signedOut ? ` Signed out ${devices} signed in as ${row.username}.` : ""} Sign in with the new password.`);
  process.exit(0);
}

const row = db
  .prepare("select id, username from account where password_hash not like '$argon2%' order by created_at limit 1")
  .get();
if (!row) {
  console.log("Every account here already has a password. Nothing was changed. For a forgotten one, run this again with --reset <username>.");
  process.exit(0);
}

const username = (await ask("Username: ")).trim();
if (!username) stop("Choose a username.");
const taken = db.prepare("select 1 from account where username = ? and id <> ?").get(username, row.id);
if (taken) stop(`The username ${username} is taken.`);
const password = await newPassword();
db.prepare("update account set username = ?, password_hash = ? where id = ?").run(username, await hash(password), row.id);
db.close();
console.log(`Done. Sign in as ${username}.`);
