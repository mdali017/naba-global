import { Router } from "express";
import { auditLogRoutes } from "./modules/audit-log/audit-log.routes.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { dealersRoutes } from "./modules/dealers/dealers.routes.js";
import { employeesRoutes } from "./modules/employees/employees.routes.js";
import { healthRoutes } from "./modules/health/health.routes.js";
import { mastersRoutes } from "./modules/masters/masters.routes.js";
import { platformRoutes } from "./modules/platform/platform.routes.js";
import { productsRoutes } from "./modules/products/products.routes.js";
import { rolesRoutes } from "./modules/roles/roles.routes.js";
import { settingsRoutes } from "./modules/settings/settings.routes.js";
import { suppliersRoutes } from "./modules/suppliers/suppliers.routes.js";
import { usersRoutes } from "./modules/users/users.routes.js";

/** Every module mounts its router here, under /api/v1. */
export const apiRoutes = Router();

apiRoutes.use("/health", healthRoutes);
apiRoutes.use("/auth", authRoutes);
apiRoutes.use("/users", usersRoutes);
apiRoutes.use("/roles", rolesRoutes);
apiRoutes.use("/settings", settingsRoutes);
apiRoutes.use("/masters", mastersRoutes);
apiRoutes.use("/products", productsRoutes);
apiRoutes.use("/dealers", dealersRoutes);
apiRoutes.use("/suppliers", suppliersRoutes);
apiRoutes.use("/employees", employeesRoutes);
apiRoutes.use("/audit-log", auditLogRoutes);
apiRoutes.use("/platform", platformRoutes);
