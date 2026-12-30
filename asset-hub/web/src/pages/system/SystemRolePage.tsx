import { useParams } from "react-router-dom";
import RoleManagementClient from "./RoleManagementClient";

export default function SystemRolePage() {
  const { locale = "en" } = useParams();
  return <RoleManagementClient locale={locale} initialRoles={[]} />;
}
