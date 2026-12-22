const express = require('express');
const router = express.Router();
const blogController = require('../../../controllers/blog.controller');
const pdfUpload = require("../../../middleware/file-upload.middleware");

const constants = require('../../../utils/constants');
const { authorization } = require('../../../middleware/authorization.middleware');
const { signedInWriteLimiter } = require('../../../middleware/rateLimit.middleware');
const adminOnly = authorization([constants.roles.admin]);

router.post('/addblog',
    pdfUpload.fileUpload(
        "blogs",
        ["pdf", "image"],
        [{
            name: "featuredImage",
            maxCount: 1
        },
      { name: "imageThumb", maxCount: 1 }, // B8 thumbnail from the browser
        {
            name: "images",
            maxCount: 4,
        },
        ]
    ),
    blogController.createBlog);
router.post('/getallblogs', blogController.getAllBlogs);
router.get('/:blogid/getblogbyid', blogController.getBlogById);
router.put('/:blogid/updateblog',
    signedInWriteLimiter,
    pdfUpload.fileUpload(
        "blogs",
        ["pdf", "image"],
        [{
            name: "featuredImage",
            maxCount: 1
        },
      { name: "imageThumb", maxCount: 1 }, // B8 thumbnail from the browser
        {
            name: "images",
            maxCount: 4,
        },
        ]
    ),
    blogController.updateBlog);
router.delete('/:blogid/deleteblog', blogController.deleteBlog);
// A permanent delete has no undo: Admin only.
router.delete('/:blogid/permanentdeleteblog', signedInWriteLimiter, adminOnly, blogController.permanentDeleteBlog);

module.exports = router;