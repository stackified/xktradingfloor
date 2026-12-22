#!/usr/bin/env node
/**
 * Read-only: lists every Admin and Operator account with its creation date,
 * so that unknown staff accounts can be found.
 *
 * It only reads. It never creates, changes or deletes a user.
 *
 * Usage (from backend/, with .env present):
 *   node scripts/list-staff-accounts.js            # table
 *   node scripts/list-staff-accounts.js --json     # JSON, for a file or a diff
 *   node scripts/list-staff-accounts.js --days 60  # mark accounts newer than 60 days (default 90)
 *
 * The output holds names and e-mail addresses. Do not paste it into a public
 * place (issue, pull request, chat).
 */

const mongoose = require("mongoose");
const environment = require("../utils/environment");
const constants = require("../utils/constants");
const UserModel = require("../models/user.model");

const asJson = process.argv.includes("--json");
const daysArg = process.argv.indexOf("--days");
const recentDays = daysArg > -1 ? Math.max(1, parseInt(process.argv[daysArg + 1], 10) || 90) : 90;

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "unknown");

(async () => {
    await mongoose.connect(environment.database.uri);

    const staffRoles = [constants.roles.admin, constants.roles.operator];
    // Read with lean(): plain objects, no documents that could be saved.
    const staff = await UserModel.find({ role: { $in: staffRoles } })
        .select("fullName email role isActive isDeleted createdAt updatedAt")
        .sort({ role: 1, createdAt: 1 })
        .lean();
    const byRole = await UserModel.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]);

    const since = Date.now() - recentDays * 24 * 60 * 60 * 1000;
    const rows = staff.map((u) => ({
        role: u.role,
        email: u.email || "",
        name: u.fullName || "",
        created: day(u.createdAt),
        lastChange: day(u.updatedAt),
        active: Boolean(u.isActive),
        deleted: Boolean(u.isDeleted),
        recent: Boolean(u.createdAt && new Date(u.createdAt).getTime() >= since),
        id: String(u._id),
    }));

    if (asJson) {
        console.log(JSON.stringify({ generatedAt: new Date().toISOString(), recentDays, countsByRole: byRole, staff: rows }, null, 2));
    } else {
        console.log(`Staff accounts (Admin and Operator): ${rows.length}`);
        console.log(`"NEW" = created in the last ${recentDays} days. Compare each row with the staff you know.\n`);
        console.log(["ROLE".padEnd(9), "CREATED".padEnd(11), "CHANGED".padEnd(11), "ACTIVE".padEnd(7), "DELETED".padEnd(8), "NEW".padEnd(4), "EMAIL".padEnd(38), "NAME"].join(" "));
        for (const r of rows) {
            console.log([
                r.role.padEnd(9), r.created.padEnd(11), r.lastChange.padEnd(11), (r.active ? "yes" : "no").padEnd(7),
                (r.deleted ? "yes" : "no").padEnd(8), (r.recent ? "NEW" : "").padEnd(4), r.email.padEnd(38), r.name,
            ].join(" "));
        }
        console.log("\nAll accounts by role:");
        for (const g of byRole.sort((a, b) => String(a._id).localeCompare(String(b._id)))) {
            console.log(`  ${String(g._id || "(none)").padEnd(10)} ${g.count}`);
        }
        console.log("\nNothing was changed. To remove an unknown account, use the admin panel or ask before any database change.");
    }

    await mongoose.disconnect();
})().catch(async (error) => {
    console.error("Could not list the accounts:", error.message);
    try { await mongoose.disconnect(); } catch (e) { /* not connected */ }
    process.exit(1);
});
