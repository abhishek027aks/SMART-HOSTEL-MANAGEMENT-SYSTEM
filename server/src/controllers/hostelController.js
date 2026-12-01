const { randomBytes } = require("node:crypto");
const mongoose = require("mongoose");
const Hostel = require("../models/Hostel");
const Block = require("../models/Block");
const Floor = require("../models/Floor");
const Room = require("../models/Room");
const Bed = require("../models/Bed");
const Student = require("../models/Student");
const Allocation = require("../models/Allocation");
const hostelScope = require("../utils/hostelScope");
const auditService = require("../services/auditService");

const SAFE_FIELDS = "name hostelCode photoUrl galleryImages address city state pincode location contact email roomSetup pricing paymentSettings status createdAt updatedAt";
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const safeHostel = (hostel) => {
    const record = typeof hostel.toObject === "function" ? hostel.toObject() : { ...hostel };
    delete record.accessCode;
    delete record.ownerId;
    return record;
};
const isImageUrl = (value) => {
    if (!value) return true;
    try {
        const url = new URL(value);
        return url.protocol === "http:" || url.protocol === "https:";
    } catch {
        return false;
    }
};

const getCurrent = async (req, res, next) => {
    try {
        const fields = req.auth?.role === "OWNER" ? `${SAFE_FIELDS} accessCode` : SAFE_FIELDS;
        const hostel = await Hostel.findOne(hostelScope(req, { isDeleted: { $ne: true } })).select(fields).lean();
        if (!hostel) return res.status(404).json({ status: "error", message: "Hostel not found." });
        return res.status(200).json({
            status: "success",
            data: { ...hostel, ...(req.auth?.role === "OWNER" ? {} : { accessCode: undefined }) }
        });
    } catch (error) {
        return next(error);
    }
};

const updateCurrent = async (req, res, next) => {
    try {
        const allowed = ["name", "photoUrl", "galleryImages", "address", "city", "state", "pincode", "location", "contact", "email", "roomSetup", "pricing", "paymentSettings"];
        const body = req.body;
        if (!body || typeof body !== "object" || Array.isArray(body)) return res.status(400).json({ status: "error", message: "A JSON object is required." });
        const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
        if (unknown.length) return res.status(400).json({ status: "error", message: `Unsupported field: ${unknown[0]}.` });
        if (!Object.keys(body).length) return res.status(400).json({ status: "error", message: "Provide at least one hostel field to update." });
        const update = {};
        for (const field of allowed) {
            if (!Object.hasOwn(body, field)) continue;
            const value = body[field];
            if (["galleryImages"].includes(field)) {
                if (!Array.isArray(value) || value.length > 8 || value.some((url) => typeof url !== "string" || url.length > 2048 || !isImageUrl(url))) {
                    return res.status(400).json({ status: "error", message: "galleryImages must contain up to 8 valid HTTP(S) image URLs." });
                }
                update[field] = value.map((url) => url.trim());
            } else if (field === "photoUrl") {
                if (typeof value !== "string" || value.length > 2048 || !(isImageUrl(value) || /^\/api\/uploads\/photos\/[a-f\d-]{36}\.(?:jpg|png|webp)$/i.test(value))) return res.status(400).json({ status: "error", message: "photoUrl must be an uploaded photo reference or valid HTTP(S) URL." });
                update[field] = value.trim();
            } else if (field === "location") {
                if (!value || typeof value !== "object" || Array.isArray(value) ||
                    !Number.isFinite(value.latitude) || value.latitude < -90 || value.latitude > 90 ||
                    !Number.isFinite(value.longitude) || value.longitude < -180 || value.longitude > 180) {
                    return res.status(400).json({ status: "error", message: "location must contain valid latitude and longitude values." });
                }
                update[field] = { latitude: value.latitude, longitude: value.longitude, capturedAt: new Date() };
            } else if (field === "paymentSettings") {
                if (!value || typeof value !== "object" || Array.isArray(value)) {
                    return res.status(400).json({ status: "error", message: "paymentSettings must be an object." });
                }

                const unknownSettings = Object.keys(value).find(
                    (key) => !["upiId", "payeeName"].includes(key)
                );
                if (unknownSettings) {
                    return res.status(400).json({
                        status: "error",
                        message: `Unsupported payment setting: ${unknownSettings}.`
                    });
                }

                const upiId = typeof value.upiId === "string" ? value.upiId.trim() : "";
                const payeeName = typeof value.payeeName === "string" ? value.payeeName.trim() : "";

                if (upiId.length > 120 || (upiId && !/^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,100}$/.test(upiId))) {
                    return res.status(400).json({ status: "error", message: "Enter a valid UPI ID, or leave it blank." });
                }
                if (payeeName.length > 100) {
                    return res.status(400).json({ status: "error", message: "Payee name must be 100 characters or shorter." });
                }

                update[field] = { upiId, payeeName };
            } else if (field === "pricing") {
                if (!value || typeof value !== "object" || Array.isArray(value)) {
                    return res.status(400).json({ status: "error", message: "pricing must be an object." });
                }

                const amountFields = [
                    "singleSharing", "doubleSharing", "tripleSharing", "fourSharing",
                    "securityDeposit", "messCharges"
                ];
                const supportedFields = [...amountFields, "messIncluded"];
                const unknownField = Object.keys(value).find((key) => !supportedFields.includes(key));

                if (unknownField) {
                    return res.status(400).json({
                        status: "error",
                        message: `Unsupported pricing field: ${unknownField}.`
                    });
                }

                const cleaned = {};

                for (const key of amountFields) {
                    const amount = value[key];
                    if (amount === undefined || amount === null || amount === "") {
                        cleaned[key] = null;
                        continue;
                    }

                    const minimum = ["securityDeposit", "messCharges"].includes(key) ? 0 : 1;
                    if (typeof amount !== "number" || !Number.isFinite(amount) || amount < minimum || amount > 10000000) {
                        return res.status(400).json({
                            status: "error",
                            message: `${key} must be a valid INR amount.`
                        });
                    }
                    cleaned[key] = amount;
                }

                if (
                    value.messIncluded !== undefined &&
                    value.messIncluded !== null &&
                    typeof value.messIncluded !== "boolean"
                ) {
                    return res.status(400).json({
                        status: "error",
                        message: "messIncluded must be true, false, or null."
                    });
                }

                cleaned.messIncluded = value.messIncluded ?? null;
                update[field] = cleaned;
            } else if (field === "roomSetup") {
                if (!value || typeof value !== "object" || Array.isArray(value)) return res.status(400).json({ status: "error", message: "roomSetup must be an object." });
                const { totalRooms, totalBeds, bedsPerRoom, roomTypes } = value;
                if (![totalRooms, totalBeds, bedsPerRoom].every((number) => Number.isInteger(number) && number >= 0 && number <= 100000) || !Array.isArray(roomTypes) || roomTypes.length > 8 || roomTypes.some((type) => typeof type !== "string" || !type.trim() || type.length > 64)) {
                    return res.status(400).json({ status: "error", message: "roomSetup contains invalid capacity or room type values." });
                }
                update[field] = { totalRooms, totalBeds, bedsPerRoom, roomTypes: roomTypes.map((type) => type.trim()) };
            } else {
                const maxLength = field === "address" ? 512 : 128;
                if (typeof value !== "string" || value.trim().length > maxLength) return res.status(400).json({ status: "error", message: `${field} must be a string of at most ${maxLength} characters.` });
                if (["name"].includes(field) && !value.trim()) return res.status(400).json({ status: "error", message: `${field} cannot be empty.` });
                if (field === "email" && value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) return res.status(400).json({ status: "error", message: "email must be a valid email address." });
                update[field] = value.trim();
            }
        }
        const hostel = await Hostel.findOne(hostelScope(req, { isDeleted: { $ne: true } }));
        if (!hostel) return res.status(404).json({ status: "error", message: "Hostel not found." });
        hostel.set(update);
        await hostel.save();
        return res.status(200).json({ status: "success", data: hostel.toObject({ transform: (doc, ret) => { delete ret.accessCode; delete ret.ownerId; return ret; } }) });
    } catch (error) {
        if (error.statusCode) return res.status(error.statusCode).json({ status: "error", message: error.message });
        if (error.name === "ValidationError") return res.status(400).json({ status: "error", message: error.message });
        return next(error);
    }
};

const rotateAccessCode = async (req, res, next) => {
    try {
        const hostel = await Hostel.findOne(hostelScope(req, { isDeleted: { $ne: true }, status: "ACTIVE" }));
        if (!hostel) return res.status(404).json({ status: "error", message: "Hostel not found." });

        let accessCode = "";
        for (let attempt = 0; attempt < 10; attempt += 1) {
            const candidate = `HAC-${randomBytes(5).toString("hex").toUpperCase()}`;
            const collision = await Hostel.exists({ _id: { $ne: hostel._id }, accessCode: candidate });
            if (!collision) {
                accessCode = candidate;
                break;
            }
        }
        if (!accessCode) return res.status(503).json({ status: "error", message: "Unable to generate a unique access code. Please retry." });

        hostel.accessCode = accessCode;
        await hostel.save();
        await auditService.write(req, {
            action: "HOSTEL_ACCESS_CODE_ROTATED",
            entityType: "HOSTEL",
            entityId: hostel._id,
            details: { hostelCode: hostel.hostelCode }
        });
        return res.status(200).json({ status: "success", data: { accessCode } });
    } catch (error) {
        return next(error);
    }
};

const updateById = async (req, res, next) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ status: "error", message: "Invalid hostel identifier." });
    req.tenant = { hostelId: req.params.id };
    return updateCurrent(req, res, next);
};

const listPublic = async (req, res, next) => {
    try {
        const page = Number(req.query.page || 1);
        const limit = Number(req.query.limit || 9);
        const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

        if (
            !Number.isInteger(page) || page < 1 ||
            !Number.isInteger(limit) || limit < 1 || limit > 24 ||
            q.length > 100
        ) {
            return res.status(400).json({
                status: "error",
                message: "Invalid pagination or search parameters."
            });
        }

        const filter = {
            status: "ACTIVE",
            isDeleted: { $ne: true }
        };

        if (q) {
            const escapedQuery = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            filter.$or = ["name", "address", "city", "state", "pincode"].map(
                (field) => ({
                    [field]: {
                        $regex: escapedQuery,
                        $options: "i"
                    }
                })
            );
        }

        const publicFields =
            "name photoUrl galleryImages address city state pincode location contact email roomSetup pricing createdAt ownerId";

        const [items, total] = await Promise.all([
            Hostel.find(filter)
                .select(publicFields)
                .sort({ createdAt: -1, _id: 1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .populate({ path: "ownerId", select: "name photoUrl" })
                .lean(),
            Hostel.countDocuments(filter)
        ]);

        return res.status(200).json({
            status: "success",
            data: {
                items: items.map((hostel) => {
                    const owner = hostel.ownerId && typeof hostel.ownerId === "object" ? hostel.ownerId : null;
                    const ownerPhotoUrl = typeof owner?.photoUrl === "string"
                        ? owner.photoUrl.replace(/^\/api\/uploads\/photos\//, "/api/uploads/public/owner-photos/")
                        : "";
                    delete hostel.ownerId;
                    return { ...hostel, ownerProfile: owner ? { name: owner.name || "Hostel owner", photoUrl: ownerPhotoUrl } : null };
                }),
                pagination: {
                    page,
                    limit,
                    total,
                    pages: Math.ceil(total / limit)
                }
            }
        });
    } catch (error) {
        return next(error);
    }
};
const listAll = async (req, res, next) => {
    try {
        const page = Number(req.query.page || 1);
        const limit = Number(req.query.limit || 25);
        const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
        if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100 || q.length > 100) return res.status(400).json({ status: "error", message: "Invalid pagination or search parameters." });
        const filter = { isDeleted: req.query.archived === "true" ? true : { $ne: true } };
        if (q) filter.$or = ["name", "hostelCode", "city", "state"].map((field) => ({ [field]: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }));
        const [items, total] = await Promise.all([
            Hostel.find(filter).select(SAFE_FIELDS).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
            Hostel.countDocuments(filter)
        ]);
        return res.status(200).json({ status: "success", data: { items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
    } catch (error) {
        return next(error);
    }
};

const archiveById = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ status: "error", message: "Invalid hostel identifier." });
        const hostel = await Hostel.findOne({ _id: req.params.id, isDeleted: { $ne: true } });
        if (!hostel) return res.status(404).json({ status: "error", message: "Hostel not found." });
        const hostelId = hostel._id;
        const activeStructure = { hostelId, isDeleted: { $ne: true } };
        const activeStudent = { ...activeStructure, status: "ACTIVE" };
        const activeAllocation = { hostelId, status: "ACTIVE" };
        const dependent = await Promise.all([
            Block.exists(activeStructure),
            Floor.exists(activeStructure),
            Room.exists(activeStructure),
            Bed.exists(activeStructure),
            Student.exists(activeStudent),
            Allocation.exists(activeAllocation)
        ]);
        if (dependent.some(Boolean)) {
            return res.status(409).json({ status: "error", message: "Archive active students, allocations, blocks, floors, rooms, and beds before archiving this hostel. Historical records are retained." });
        }
        hostel.status = "INACTIVE";
        hostel.isDeleted = true;
        await hostel.save();
        if (req.tenant?.hostelId) {
            await auditService.write(req, {
                action: "HOSTEL_ARCHIVED_BY_OWNER",
                entityType: "HOSTEL",
                entityId: hostel._id,
                details: { hostelCode: hostel.hostelCode }
            });
        }
        return res.status(200).json({ status: "success", data: safeHostel(hostel) });
    } catch (error) {
        return next(error);
    }
};

const archiveCurrent = async (req, res, next) => {
    try {
        const hostel = await Hostel.findOne({
            ...hostelScope(req, { isDeleted: { $ne: true } }),
            ownerId: req.auth.id
        }).select("_id").lean();
        if (!hostel) return res.status(404).json({ status: "error", message: "Your owned hostel was not found." });
        req.params = { ...req.params, id: String(hostel._id) };
        return archiveById(req, res, next);
    } catch (error) {
        return next(error);
    }
};

const restoreById = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ status: "error", message: "Invalid hostel identifier." });
        const hostel = await Hostel.findOne({ _id: req.params.id, isDeleted: true });
        if (!hostel) return res.status(404).json({ status: "error", message: "Archived hostel not found." });
        hostel.status = "ACTIVE";
        hostel.isDeleted = false;
        await hostel.save();
        return res.status(200).json({ status: "success", data: safeHostel(hostel) });
    } catch (error) {
        return next(error);
    }
};

const getById = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ status: "error", message: "Invalid hostel identifier." });
        const hostel = await Hostel.findOne({ _id: req.params.id, isDeleted: { $ne: true } }).select(SAFE_FIELDS).lean();
        if (!hostel) return res.status(404).json({ status: "error", message: "Hostel not found." });
        return res.status(200).json({ status: "success", data: hostel });
    } catch (error) {
        return next(error);
    }
};

const setStatus = async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ status: "error", message: "Invalid hostel identifier." });
        if (!req.body || !["ACTIVE", "INACTIVE"].includes(req.body.status)) return res.status(400).json({ status: "error", message: "status must be ACTIVE or INACTIVE." });
        const hostel = await Hostel.findOneAndUpdate(
            { _id: req.params.id, isDeleted: { $ne: true } },
            { $set: { status: req.body.status } },
            { new: true, runValidators: true }
        ).select(SAFE_FIELDS).lean();
        if (!hostel) return res.status(404).json({ status: "error", message: "Hostel not found." });
        return res.status(200).json({ status: "success", data: hostel });
    } catch (error) {
        return next(error);
    }
};
module.exports = { archiveById, archiveCurrent, getCurrent, getById, listAll, listPublic, restoreById, rotateAccessCode, setStatus, updateById, updateCurrent };
