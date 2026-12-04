function isAdminRole(role) {
  return role === "system_admin" || role === "admin";
}

module.exports = { isAdminRole };
