const mongoose = require("mongoose");

const RESERVED_USER_SLUGS = new Set(["me", "verified-traders"]);

// Page size: 10 by default, at most MAX_PAGE_SIZE. "0", a negative number or
// text used to mean "no limit" and returned every row of a collection.
const MAX_PAGE_SIZE = 1000;
exports.MAX_PAGE_SIZE = MAX_PAGE_SIZE;
exports.getPagination = (page, size) => {
    const wanted = Math.floor(Number(size));
    const limit = Number.isFinite(wanted) && wanted > 0 ? Math.min(wanted, MAX_PAGE_SIZE) : 10;
    const pageNumber = Math.floor(Number(page));
    const offset = Number.isFinite(pageNumber) && pageNumber > 1 ? (pageNumber - 1) * limit : 0;

    return { limit, offset };
};

exports.getPaginationData = (data, page, limit) => {
    const { count: totalItems, docs } = data;
    const currentPage = page ? +page : 1;
    const totalPages = Math.ceil(totalItems / limit);
    return {
        data: docs,
        ...(limit
            ? { pagination: { totalItems, totalPages, currentPage, pageSize: limit } }
            : {}),
    };
};

exports.escapeRegex = (str) => {
    if (str && typeof str === 'string') {
        let searchString;
        searchString = str.trim().replace(/^[^a-zA-Z0-9]+/, '');
        searchString = searchString.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return searchString;
    } else {
        return "";
    }
};

exports.isValidObjectId = (id) => {
    if (!id) return false;
    if (!mongoose.Types.ObjectId.isValid(id)) return false;
    return String(new mongoose.Types.ObjectId(id)) === String(id);
};

exports.isReservedUserSlug = (value) => {
    return RESERVED_USER_SLUGS.has(String(value || "").toLowerCase());
};
