package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.api.Permission
import io.github.zekurio.matinee.api.User

fun can(user: User?, permission: String): Boolean {
    if (user == null) return false
    return user.permissions.contains(Permission.allValue) || user.permissions.contains(permission)
}

fun runsQueue(user: User?): Boolean =
    can(user, Permission.adminRequestRead) &&
        (can(user, Permission.adminRequestApprove) || can(user, Permission.adminRequestDecline))

fun sortPermissions(permissions: Iterable<String>): List<String> {
    val order = Permission.all.withIndex().associate { (i, p) -> p to i }
    return permissions.distinct().sortedBy { order[it] ?: Int.MAX_VALUE }
}
