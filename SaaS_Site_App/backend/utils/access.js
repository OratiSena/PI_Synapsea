function organizationAdminScope(organization, admin = "?") {
  return `EXISTS (SELECT 1 FROM synapsea.organization_admins oa
    WHERE oa.organization_id = ${organization} AND oa.admin_id = ${admin})`;
}

function studentOrganizationScope(organization, student) {
  return `EXISTS (SELECT 1 FROM synapsea.organization_students enrollment
    WHERE enrollment.organization_id = ${organization} AND enrollment.student_id = ${student}
      AND enrollment.expires_at > now())`;
}

function adminAccountVisibility(adminId, account, exclusive = false) {
  return {
    sql: `EXISTS (
      SELECT 1 FROM synapsea.academic_memberships member
      JOIN synapsea.organization_admins oa ON oa.organization_id = member.organization_id
      WHERE member.user_id = ${account}.id AND member.role = ${account}.role AND oa.admin_id = ?
        ${exclusive ? `AND NOT EXISTS (
          SELECT 1 FROM synapsea.academic_memberships external
          WHERE external.user_id = member.user_id AND external.organization_id <> member.organization_id
        )` : ""}
    )`,
    params: [adminId]
  };
}

function ownerVisibility(user, owner) {
  if (user.role !== "professor") return { sql: `${owner} = ?`, params: [user.id] };
  return {
    sql: `(${owner} = ? OR EXISTS (
      SELECT 1 FROM synapsea.class_teachers teachers
      JOIN synapsea.users student ON student.id = ${owner}
      WHERE teachers.teacher_id = ?
        AND student.role = 'aluno' AND student.status = 'active'
        AND NOT student.email_verification_required
        AND (EXISTS (
          SELECT 1 FROM synapsea.class_students cs WHERE cs.class_id = teachers.class_id AND cs.student_id = student.id
        ) OR EXISTS (
          SELECT 1 FROM synapsea.class_groups class_group
          JOIN synapsea.group_students students ON students.group_id = class_group.id
          WHERE class_group.class_id = teachers.class_id AND students.student_id = student.id
        ))
    ))`,
    params: [user.id, user.id]
  };
}

function isUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

function sharedPatientScope(patient, share) {
  return `${patient}.archived_at IS NULL AND NOT ${patient}.is_personal AND EXISTS (
    SELECT 1 FROM synapsea.users patient_owner
    WHERE patient_owner.id = ${patient}.user_id AND patient_owner.status = 'active'
      AND NOT patient_owner.email_verification_required
      AND ((patient_owner.role = 'aluno' AND ${share}.student_id = patient_owner.id)
        OR (patient_owner.role = 'professor' AND ${share}.student_id IS NULL AND EXISTS (
          SELECT 1 FROM synapsea.class_groups g JOIN synapsea.class_teachers t ON t.class_id = g.class_id
          WHERE g.id = ${share}.group_id AND t.teacher_id = patient_owner.id
        )))
  )`;
}

function patientVisibility(user, alias) {
  if (user.role === "system_admin") return {
    sql: `(${alias}.archived_at IS NULL AND (NOT ${alias}.is_personal OR ${alias}.user_id = ?))`, params: [user.id]
  };
  if (user.role === "admin") {
    const owner = adminAccountVisibility(user.id, "patient_owner", true);
    return {
      sql: `(${alias}.archived_at IS NULL AND NOT ${alias}.is_personal AND EXISTS (SELECT 1 FROM synapsea.users patient_owner
        WHERE patient_owner.id = ${alias}.user_id AND ${owner.sql}))`,
      params: owner.params
    };
  }
  const owner = ownerVisibility(user, `${alias}.user_id`);
  if (user.role !== "aluno" && user.role !== "professor") return {
    sql: `(${alias}.archived_at IS NULL AND ${owner.sql})`, params: owner.params
  };
  const group = groupVisibility(user, "shares.group_id");
  return {
    sql: `(${alias}.archived_at IS NULL AND (${alias}.user_id = ? OR (NOT ${alias}.is_personal AND (${owner.sql} OR EXISTS (
      SELECT 1 FROM synapsea.group_patient_shares shares WHERE shares.patient_id = ${alias}.id
        AND ${group.sql} AND ${sharedPatientScope(alias, "shares")}
    )))))`,
    params: [user.id, ...owner.params, ...group.params]
  };
}

function groupVisibility(user, groupId) {
  if (user.role === "system_admin") return { sql: "TRUE", params: [] };
  if (user.role === "admin") {
    return {
      sql: `EXISTS (SELECT 1 FROM synapsea.class_groups g JOIN synapsea.classes c ON c.id = g.class_id
        WHERE g.id = ${groupId} AND ${organizationAdminScope("c.organization_id")})`,
      params: [user.id]
    };
  }
  if (user.role === "professor") {
    return {
      sql: `EXISTS (
        SELECT 1 FROM synapsea.class_groups visible_group
        JOIN synapsea.class_teachers teacher ON teacher.class_id = visible_group.class_id
        WHERE visible_group.id = ${groupId} AND teacher.teacher_id = ?
      )`,
      params: [user.id]
    };
  }
  if (user.role !== "aluno") return { sql: "FALSE", params: [] };
  return {
    sql: `EXISTS (SELECT 1 FROM synapsea.group_students member
      JOIN synapsea.class_groups g ON g.id = member.group_id
      JOIN synapsea.classes c ON c.id = g.class_id
      WHERE member.group_id = ${groupId} AND member.student_id = ?
        AND ${studentOrganizationScope("c.organization_id", "member.student_id")})`,
    params: [user.id]
  };
}

function dataVisibility(user, alias, { includeShared = true } = {}) {
  if (user.role === "system_admin") return {
    sql: `NOT EXISTS (SELECT 1 FROM synapsea.patients personal
      WHERE personal.id = ${alias}.patient_id AND personal.is_personal AND personal.user_id <> ?)`,
    params: [user.id]
  };
  const patient = includeShared
    ? patientVisibility(user, "scoped_patient")
    : { sql: "scoped_patient.user_id = ?", params: [user.id] };
  const assignment = user.role === "admin" ? { sql: "FALSE", params: [] } : includeShared
    ? ownerVisibility(user, "scoped_assignment.user_id")
    : { sql: "scoped_assignment.user_id = ?", params: [user.id] };
  const group = includeShared ? groupVisibility(user, `${alias}.group_id`) : { sql: "FALSE", params: [] };
  return {
    sql: `(${group.sql} OR (${alias}.group_id IS NULL AND (EXISTS (
      SELECT 1 FROM synapsea.patients scoped_patient
      WHERE scoped_patient.id = ${alias}.patient_id AND ${patient.sql}
    ) OR (${alias}.patient_id IS NULL AND EXISTS (
      SELECT 1 FROM synapsea.device_assignments scoped_assignment
      WHERE scoped_assignment.device_id = ${alias}.device_id
        AND scoped_assignment.active AND scoped_assignment.group_id IS NULL AND ${assignment.sql}
        AND NOT EXISTS (SELECT 1 FROM synapsea.patients personal WHERE personal.id = scoped_assignment.patient_id
          AND personal.is_personal AND personal.user_id <> ?)
    )))))`,
    params: [...group.params, ...patient.params, ...assignment.params, user.id]
  };
}

function buildReadingScope(request, alias) {
  const visibility = dataVisibility(request.user, alias);
  const conditions = [visibility.sql];
  const params = [...visibility.params];
  const { patientId, deviceId, groupId } = request.query || {};
  if (request.user.demonstrationDeviceId) {
    conditions.push(`${alias}.device_id = ? AND ${alias}.patient_id IS NULL`);
    params.push(request.user.demonstrationDeviceId);
  }

  if (patientId) {
    conditions.push(`${alias}.patient_id = ?`);
    params.push(patientId);
  }
  if (Array.isArray(deviceId)) {
    conditions.push(`${alias}.device_id = ANY(?::varchar[])`);
    params.push(deviceId);
  } else if (deviceId) {
    conditions.push(`${alias}.device_id = ?`);
    params.push(deviceId);
  }
  if (groupId) {
    conditions.push(`${alias}.group_id = ?`);
    params.push(groupId);
  }
  return {
    sql: ` WHERE ${conditions.join(" AND ")}`,
    params
  };
}

function canUsePatient(user, patient) {
  return Boolean(user && patient && (user.role === "admin" || patient.userId === user.id));
}

module.exports = { buildReadingScope, patientVisibility, dataVisibility, canUsePatient,
  organizationAdminScope, studentOrganizationScope, adminAccountVisibility, groupVisibility, isUuid, sharedPatientScope };
