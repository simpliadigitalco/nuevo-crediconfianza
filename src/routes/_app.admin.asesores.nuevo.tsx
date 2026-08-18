import { createFileRoute } from "@tanstack/react-router";
import { AdminAsesoresPage } from "./_app.admin.asesores";

export const Route = createFileRoute("/_app/admin/asesores/nuevo")({
  component: AdminAsesoresPage,
  head: () => ({ meta: [{ title: "Crear asesor — CrediConfianza" }] }),
});