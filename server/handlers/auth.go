package handlers

import (
	"errors"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"dootask-kpi-server/global"
	"dootask-kpi-server/models"
)

// 身份只认 DooTask 应用令牌：每次请求带 Authorization: Bearer <令牌>，
// 服务端到主程序核实是谁、在哪些部门当负责人或管理员。核实结果短时缓存。

const identityCacheTTL = time.Minute

// 当前请求的身份
type identity struct {
	models.Person
	Role                 string // hr、manager（在某个部门当负责人或管理员）、employee
	ManagedDepartmentIDs []uint // 担任负责人或管理员的部门
}

// 安装时选的 HR（KPI_HR_USER_IDS，DooTask 用户 ID，逗号分隔）
var hrUserIDs = parseIDList(os.Getenv("KPI_HR_USER_IDS"))

// 逗号分隔的 ID 列表
func parseIDList(raw string) []uint {
	var ids []uint
	for _, s := range strings.Split(raw, ",") {
		if n, err := strconv.ParseUint(strings.TrimSpace(s), 10, 64); err == nil && n > 0 {
			ids = append(ids, uint(n))
		}
	}
	return ids
}

// 没选 HR 时由 DooTask 系统管理员担任
func isHR(userID uint, dooIdentity []string) bool {
	if len(hrUserIDs) > 0 {
		return slices.Contains(hrUserIDs, userID)
	}
	return slices.Contains(dooIdentity, "admin")
}

func bearerToken(c *gin.Context) string {
	token := c.GetHeader("Authorization")
	if strings.HasPrefix(token, "Bearer ") {
		return strings.TrimSpace(token[7:])
	}
	return ""
}

func identityCacheKey(token string) string {
	return "identity:" + token
}

var errNotAuthenticated = errors.New("未认证")

// 核实令牌
func resolveIdentity(token string) (*identity, error) {
	if token == "" {
		return nil, errNotAuthenticated
	}
	if cached, ok := global.Cache.Get(identityCacheKey(token)); ok {
		return cached.(*identity), nil
	}

	var info struct {
		dooUser
		ManagedDepartments []dooDepartment `json:"managed_departments"`
	}
	if err := orgClient(token).NewGetRequest("/api/users/info", nil, &info); err != nil || info.UserID == 0 {
		return nil, errNotAuthenticated
	}
	cacheUser(info.dooUser)

	id := &identity{Person: info.person(), Role: "employee", ManagedDepartmentIDs: []uint{}}
	for _, d := range info.ManagedDepartments {
		id.ManagedDepartmentIDs = append(id.ManagedDepartmentIDs, d.ID)
	}
	switch {
	case isHR(info.UserID, info.Identity):
		id.Role = "hr"
	case len(id.ManagedDepartmentIDs) > 0:
		id.Role = "manager"
	}
	global.Cache.Set(identityCacheKey(token), id, identityCacheTTL)
	return id, nil
}

// AuthMiddleware 应用令牌认证
func AuthMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.GetBool("is_authenticated") {
			return
		}

		token := bearerToken(c)
		id, err := resolveIdentity(token)
		if err != nil {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "未认证，请从 DooTask 打开"})
			c.Abort()
			return
		}
		if !id.IsActive {
			c.JSON(http.StatusForbidden, gin.H{"error": "账户已离职或停用"})
			c.Abort()
			return
		}

		c.Set("is_authenticated", true)
		c.Set("dootask_token", token)
		c.Set("identity", id)
		c.Set("user_id", id.ID)
		c.Set("user_name", id.Name)
		c.Set("user_role", id.Role)
		c.Next()
	}
}

func currentIdentity(c *gin.Context) *identity {
	return c.MustGet("identity").(*identity)
}

// RoleMiddleware 角色权限中间件
func RoleMiddleware(allowedRoles ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		AuthMiddleware()(c)
		if c.IsAborted() {
			return
		}

		if slices.Contains(allowedRoles, c.GetString("user_role")) {
			c.Next()
			return
		}

		c.JSON(http.StatusForbidden, gin.H{"error": "权限不足"})
		c.Abort()
	}
}

// 「团队」范围：担任负责人或管理员的部门及其全部下级部门
func teamDepartmentIDs(c *gin.Context) []uint {
	managed := currentIdentity(c).ManagedDepartmentIDs
	if len(managed) == 0 {
		return []uint{}
	}
	tree, err := loadDepartments(c.GetString("dootask_token"))
	if err != nil {
		return managed
	}
	return tree.withDescendants(managed)
}

// 当前用户
type currentUser struct {
	models.Person
	Role                 string   `json:"role"`
	DepartmentNames      []string `json:"department_names"`
	ManagedDepartmentIDs []uint   `json:"managed_department_ids"`
	TeamDepartmentIDs    []uint   `json:"team_department_ids"`
	MigrationPending     bool     `json:"migration_pending"` // 有老数据待迁移（只告诉 HR）
}

// GetCurrentUser 获取当前用户信息
func GetCurrentUser(c *gin.Context) {
	id := currentIdentity(c)
	names := []string{}
	if tree, err := loadDepartments(c.GetString("dootask_token")); err == nil {
		for _, departmentID := range id.DepartmentIDs {
			if d, ok := tree.byID[departmentID]; ok {
				names = append(names, d.Name)
			}
		}
	}
	c.JSON(http.StatusOK, gin.H{"data": currentUser{
		Person:               id.Person,
		Role:                 id.Role,
		DepartmentNames:      names,
		ManagedDepartmentIDs: id.ManagedDepartmentIDs,
		TeamDepartmentIDs:    teamDepartmentIDs(c),
		MigrationPending:     id.Role == "hr" && legacyMigrationPending(),
	}})
}
