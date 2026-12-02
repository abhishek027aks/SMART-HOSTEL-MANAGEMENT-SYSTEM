const assert = require("node:assert/strict");
const test = require("node:test");
const authController = require("../src/controllers/authController");
const Hostel = require("../src/models/Hostel");
const HostelMembership = require("../src/models/HostelMembership");
const User = require("../src/models/User");
const ROLES = require("../src/constants/roles");

const ownerId = "64b64c1a1e2c3d4e5f607181";
const response = () => ({ statusCode: 200, payload: null, status(code) { this.statusCode = code; return this; }, json(value) { this.payload = value; return this; } });
const request = { auth: { id: ownerId, role: ROLES.OWNER } };

test("owner account deactivation is blocked until owned active hostels are archived", async () => {
    const originalExists = Hostel.exists;
    try {
        Hostel.exists = async (filter) => { assert.equal(String(filter.ownerId), ownerId); return { _id: "active-hostel" }; };
        const res = response();
        await authController.archiveCurrentOwnerAccount(request, res, (error) => { throw error; });
        assert.equal(res.statusCode, 409);
        assert.match(res.payload.message, /Archive your owned hostel/i);
    } finally { Hostel.exists = originalExists; }
});

test("owner account deactivation soft-deletes the user and memberships after hostel archive", async () => {
    const originalExists = Hostel.exists;
    const originalFindOne = User.findOne;
    const originalUpdateMany = HostelMembership.updateMany;
    let membershipFilter;
    let membershipUpdate;
    const user = { _id: ownerId, status: "ACTIVE", isDeleted: false, save: async () => {} };
    try {
        Hostel.exists = async () => null;
        User.findOne = async (filter) => { assert.equal(String(filter._id), ownerId); return user; };
        HostelMembership.updateMany = async (filter, update) => { membershipFilter = filter; membershipUpdate = update; return { modifiedCount: 1 }; };
        const res = response();
        await authController.archiveCurrentOwnerAccount(request, res, (error) => { throw error; });
        assert.equal(res.statusCode, 200);
        assert.equal(user.status, "INACTIVE");
        assert.equal(user.isDeleted, true);
        assert.equal(String(membershipFilter.userId), ownerId);
        assert.deepEqual(membershipUpdate, { $set: { status: "INACTIVE", isDeleted: true } });
    } finally { Hostel.exists = originalExists; User.findOne = originalFindOne; HostelMembership.updateMany = originalUpdateMany; }
});
