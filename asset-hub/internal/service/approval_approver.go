package service

import (
	"errors"
	"fmt"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
	"github.com/dootask/asset-hub/internal/repo"
)

func ResolveApproverFromConfig(store *repo.Store, cfg model.ActionConfig, requested *repo.ApprovalActor) (*repo.ApprovalActor, error) {
	var cleaned *repo.ApprovalActor
	if requested != nil && strings.TrimSpace(requested.ID) != "" {
		cleaned = &repo.ApprovalActor{
			ID:   strings.TrimSpace(requested.ID),
			Name: strings.TrimSpace(requested.Name),
		}
	}

	switch cfg.DefaultApproverType {
	case "none", "":
		return cleaned, nil

	case "user":
		candidates := cfg.DefaultApproverRefs
		if len(candidates) == 0 {
			return nil, errors.New("审批配置未设置候选审批用户，请联系管理员配置。")
		}
		if cleaned != nil {
			for _, c := range candidates {
				if c == cleaned.ID {
					return cleaned, nil
				}
			}
			return nil, errors.New("选择的审批人不在配置允许的用户范围内。")
		}
		if len(candidates) == 1 {
			return &repo.ApprovalActor{ID: candidates[0]}, nil
		}
		return nil, nil

	case "role":
		if len(cfg.DefaultApproverRefs) == 0 {
			return nil, errors.New("审批配置不合法，请联系管理员检查默认审批人配置。")
		}
		roleID := cfg.DefaultApproverRefs[0]
		role, err := store.GetRoleByID(roleID)
		if err != nil {
			return nil, err
		}
		roleName := roleID
		var members []string
		if role != nil {
			if role.Name != "" {
				roleName = role.Name
			}
			members = role.Members
		}
		if len(members) == 0 {
			return nil, fmt.Errorf("审批配置的默认角色 (%s) 暂无成员，无法指派审批人。", roleName)
		}
		if cleaned != nil {
			for _, m := range members {
				if m == cleaned.ID {
					return cleaned, nil
				}
			}
			return nil, fmt.Errorf("选择的审批人不在角色 (%s) 成员列表中。", roleName)
		}
		if len(members) == 1 {
			return &repo.ApprovalActor{ID: members[0]}, nil
		}
		return nil, nil

	default:
		return nil, errors.New("审批配置不合法，请联系管理员检查默认审批人配置。")
	}
}
