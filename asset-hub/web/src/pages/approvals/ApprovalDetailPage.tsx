import { useParams } from "react-router-dom";
import ApprovalDetailPageClient from "@/components/approvals/ApprovalDetailPageClient";
import { useRefreshCounter } from "@/lib/compat/navigation";

export default function ApprovalDetailPage() {
  const { locale = "en", id = "" } = useParams();
  const refreshTick = useRefreshCounter();
  return <ApprovalDetailPageClient key={`${id}-${refreshTick}`} locale={locale} id={id} />;
}
