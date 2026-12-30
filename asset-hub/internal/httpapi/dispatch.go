package httpapi

import (
	"net/http"
	"strings"
)

func splitSubPath(fullPath, prefix string) []string {
	sub := strings.Trim(strings.TrimPrefix(fullPath, prefix), "/")
	if sub == "" {
		return nil
	}
	return strings.Split(sub, "/")
}

func (s *Server) dispatchAssets(w http.ResponseWriter, r *http.Request) {
	segs := splitSubPath(r.URL.Path, "/api/assets/")
	m := r.Method
	switch len(segs) {
	case 1:
		switch segs[0] {
		case "deleted":
			if m == http.MethodGet {
				s.handleListDeletedAssets(w, r)
				return
			}
		case "export":
			if m == http.MethodGet {
				s.handleExportAssets(w, r)
				return
			}
		case "import":
			if m == http.MethodPost {
				s.handleImportAssets(w, r)
				return
			}
		case "categories":
			switch m {
			case http.MethodGet:
				s.handleListAssetCategories(w, r)
				return
			case http.MethodPost:
				s.handleCreateAssetCategory(w, r)
				return
			}
		case "inventory-tasks":
			switch m {
			case http.MethodGet:
				s.handleListInventoryTasks(w, r)
				return
			case http.MethodPost:
				s.handleCreateInventoryTask(w, r)
				return
			}
		default:
			r.SetPathValue("id", segs[0])
			switch m {
			case http.MethodGet:
				s.handleGetAsset(w, r)
				return
			case http.MethodPut:
				s.handleUpdateAsset(w, r)
				return
			case http.MethodDelete:
				s.handleDeleteAsset(w, r)
				return
			}
		}
	case 2:
		switch segs[0] {
		case "export":
			if segs[1] == "template" && m == http.MethodGet {
				s.handleExportAssetTemplate(w, r)
				return
			}
		case "operations":
			if segs[1] == "export" && m == http.MethodGet {
				s.handleExportAssetOperations(w, r)
				return
			}
		case "borrows":
			if segs[1] == "overdue" {
				switch m {
				case http.MethodGet:
					s.handleListOverdueBorrows(w, r)
					return
				case http.MethodPost:
					s.handleNotifyOverdueBorrows(w, r)
					return
				}
			}
		case "categories":
			r.SetPathValue("id", segs[1])
			switch m {
			case http.MethodGet:
				s.handleGetAssetCategory(w, r)
				return
			case http.MethodPut:
				s.handleUpdateAssetCategory(w, r)
				return
			case http.MethodDelete:
				s.handleDeleteAssetCategory(w, r)
				return
			}
		case "inventory-tasks":
			r.SetPathValue("id", segs[1])
			switch m {
			case http.MethodGet:
				s.handleGetInventoryTask(w, r)
				return
			case http.MethodPut:
				s.handleUpdateInventoryTask(w, r)
				return
			}
		default:
			r.SetPathValue("id", segs[0])
			switch segs[1] {
			case "dispose":
				if m == http.MethodPost {
					s.handleDisposeAsset(w, r)
					return
				}
			case "operations":
				switch m {
				case http.MethodGet:
					s.handleListAssetOperations(w, r)
					return
				case http.MethodPost:
					s.handleCreateAssetOperation(w, r)
					return
				}
			case "restore":
				if m == http.MethodPost {
					s.handleRestoreAsset(w, r)
					return
				}
			case "permanent":
				if m == http.MethodDelete {
					s.handlePermanentDeleteAsset(w, r)
					return
				}
			}
		}
	case 3:
		if segs[0] == "inventory-tasks" && segs[2] == "export" && m == http.MethodGet {
			r.SetPathValue("id", segs[1])
			s.handleExportInventoryTask(w, r)
			return
		}
	}
	writeError(w, http.StatusNotFound, "NOT_FOUND", "接口不存在。")
}

func (s *Server) dispatchApprovals(w http.ResponseWriter, r *http.Request) {
	segs := splitSubPath(r.URL.Path, "/api/approvals/")
	m := r.Method
	switch len(segs) {
	case 1:
		if segs[0] == "export" {
			if m == http.MethodGet {
				s.handleExportApprovals(w, r)
				return
			}
		} else {
			r.SetPathValue("id", segs[0])
			if m == http.MethodGet {
				s.handleGetApproval(w, r)
				return
			}
		}
	case 2:
		r.SetPathValue("id", segs[0])
		switch segs[1] {
		case "detail":
			if m == http.MethodGet {
				s.handleGetApprovalDetail(w, r)
				return
			}
		case "actions":
			if m == http.MethodPost {
				s.handleApprovalAction(w, r)
				return
			}
		case "approver":
			if m == http.MethodPatch {
				s.handleReassignApprover(w, r)
				return
			}
		}
	}
	writeError(w, http.StatusNotFound, "NOT_FOUND", "接口不存在。")
}

func (s *Server) dispatchConsumables(w http.ResponseWriter, r *http.Request) {
	segs := splitSubPath(r.URL.Path, "/api/consumables/")
	m := r.Method
	switch len(segs) {
	case 1:
		switch segs[0] {
		case "deleted":
			if m == http.MethodGet {
				s.handleListDeletedConsumables(w, r)
				return
			}
		case "export":
			if m == http.MethodGet {
				s.handleExportConsumables(w, r)
				return
			}
		case "import":
			if m == http.MethodPost {
				s.handleImportConsumables(w, r)
				return
			}
		case "operations":
			if m == http.MethodGet {
				s.handleListConsumableOperations(w, r)
				return
			}
		case "categories":
			switch m {
			case http.MethodGet:
				s.handleListConsumableCategories(w, r)
				return
			case http.MethodPost:
				s.handleCreateConsumableCategory(w, r)
				return
			}
		case "alerts":
			switch m {
			case http.MethodGet:
				s.handleListConsumableAlerts(w, r)
				return
			case http.MethodDelete:
				s.handleResolveConsumableAlerts(w, r)
				return
			}
		case "inventory":
			switch m {
			case http.MethodGet:
				s.handleListConsumableInventory(w, r)
				return
			case http.MethodPost:
				s.handleCreateConsumableInventory(w, r)
				return
			}
		default:
			r.SetPathValue("id", segs[0])
			switch m {
			case http.MethodGet:
				s.handleGetConsumable(w, r)
				return
			case http.MethodPut:
				s.handleUpdateConsumable(w, r)
				return
			case http.MethodDelete:
				s.handleDeleteConsumable(w, r)
				return
			}
		}
	case 2:
		switch segs[0] {
		case "export":
			if segs[1] == "template" && m == http.MethodGet {
				s.handleExportConsumableTemplate(w, r)
				return
			}
		case "operations":
			if segs[1] == "export" && m == http.MethodGet {
				s.handleExportConsumableOperations(w, r)
				return
			}
		case "categories":
			r.SetPathValue("id", segs[1])
			switch m {
			case http.MethodPut:
				s.handleUpdateConsumableCategory(w, r)
				return
			case http.MethodDelete:
				s.handleDeleteConsumableCategory(w, r)
				return
			}
		case "alerts":
			r.SetPathValue("id", segs[1])
			if m == http.MethodPatch {
				s.handleResolveConsumableAlertByID(w, r)
				return
			}
		case "inventory":
			r.SetPathValue("id", segs[1])
			switch m {
			case http.MethodGet:
				s.handleGetConsumableInventory(w, r)
				return
			case http.MethodPut:
				s.handleUpdateConsumableInventory(w, r)
				return
			}
		default:
			r.SetPathValue("id", segs[0])
			switch segs[1] {
			case "operations":
				switch m {
				case http.MethodGet:
					s.handleListOperationsForConsumable(w, r)
					return
				case http.MethodPost:
					s.handleCreateOperationForConsumable(w, r)
					return
				}
			case "restore":
				if m == http.MethodPost {
					s.handleRestoreConsumable(w, r)
					return
				}
			case "permanent":
				if m == http.MethodDelete {
					s.handlePermanentDeleteConsumable(w, r)
					return
				}
			}
		}
	}
	writeError(w, http.StatusNotFound, "NOT_FOUND", "接口不存在。")
}
