const express = require("express");
const authController = require("../controllers/authController");
const requireAuth = require("../middleware/authMiddleware");
const { handleGalleryUpload } = require("../middleware/photoUpload");

const router = express.Router();

router.post("/login", authController.login);
router.post("/google", authController.googleLogin);
router.post("/register", handleGalleryUpload, authController.registerOwner);
router.post("/register-owner", handleGalleryUpload, authController.registerOwner);
router.get("/hostels", requireAuth, authController.listAccessibleHostels);
router.get("/me", requireAuth, authController.getCurrentUser);
router.patch("/me", requireAuth, authController.updateCurrentOwner);
router.delete("/me", requireAuth, authController.archiveCurrentOwnerAccount);

module.exports = router;
