package handlers

import (
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"dootask-kpi-server/global"
	"dootask-kpi-server/models"

	dootask "github.com/dootask/tools/server/go"
)

// 人和部门都直接读 DooTask，这里统一请求并短时缓存。都用当前用户的应用令牌。

const (
	orgCacheTTL     = 5 * time.Minute
	departmentsKey  = "org:departments"
	userKeyPrefix   = "org:user:"
	adminUserIDsKey = "org:admins"
)

// 主程序返回的部门
type dooDepartment struct {
	ID          uint   `json:"id"`
	Name        string `json:"name"`
	ParentID    uint   `json:"parent_id"`
	OwnerUserID uint   `json:"owner_userid"`
	MemberCount int    `json:"member_count"`
	TotalCount  int    `json:"total_count"`
}

// 主程序返回的成员（users/info、users/basic、users/search 共用）
type dooUser struct {
	UserID     uint     `json:"userid"`
	Email      string   `json:"email"`
	Nickname   string   `json:"nickname"`
	Profession string   `json:"profession"`
	UserImg    string   `json:"userimg"`
	Department []uint   `json:"department"`
	Identity   []string `json:"identity"`
	DisableAt  *string  `json:"disable_at"`
	Bot        int      `json:"bot"`
}

func (u dooUser) person() models.Person {
	name := u.Nickname
	if name == "" {
		name = strings.Split(u.Email, "@")[0]
	}
	return models.Person{
		ID:            u.UserID,
		Name:          name,
		Email:         u.Email,
		Avatar:        u.UserImg,
		Position:      u.Profession,
		DepartmentIDs: u.Department,
		IsActive:      u.DisableAt == nil,
	}
}

func orgClient(token string) *dootask.Client {
	return dootask.NewClient(token, dootask.WithTimeout(15*time.Second))
}

// ---------------------------------------------------------------- 部门

// 部门树（含负责人、人数），按 ID 索引
type departmentTree struct {
	list []dooDepartment
	byID map[uint]dooDepartment
}

func loadDepartments(token string) (*departmentTree, error) {
	if cached, ok := global.Cache.Get(departmentsKey); ok {
		return cached.(*departmentTree), nil
	}
	var resp struct {
		Departments []dooDepartment `json:"departments"`
	}
	if err := orgClient(token).NewGetRequest("/api/contacts/departments", nil, &resp); err != nil {
		return nil, err
	}
	tree := &departmentTree{list: resp.Departments, byID: map[uint]dooDepartment{}}
	for _, d := range resp.Departments {
		tree.byID[d.ID] = d
	}
	global.Cache.Set(departmentsKey, tree, orgCacheTTL)
	return tree, nil
}

// 部门本身加全部下级部门
func (t *departmentTree) withDescendants(ids []uint) []uint {
	children := map[uint][]uint{}
	for _, d := range t.list {
		children[d.ParentID] = append(children[d.ParentID], d.ID)
	}
	seen := map[uint]bool{}
	result := []uint{}
	queue := append([]uint{}, ids...)
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		if seen[id] {
			continue
		}
		seen[id] = true
		result = append(result, id)
		queue = append(queue, children[id]...)
	}
	return result
}

// 从这个部门往上（含自己），有负责人的各级部门；同一个负责人只取最近的一级，跳过负责人是 exclude 的
func (t *departmentTree) ownerChain(departmentID uint, exclude uint) []dooDepartment {
	chain := []dooDepartment{}
	seen := map[uint]bool{}
	owners := map[uint]bool{}
	for d, ok := t.byID[departmentID]; ok && !seen[d.ID]; d, ok = t.byID[d.ParentID] {
		seen[d.ID] = true
		if d.OwnerUserID != 0 && d.OwnerUserID != exclude && !owners[d.OwnerUserID] {
			owners[d.OwnerUserID] = true
			chain = append(chain, d)
		}
	}
	return chain
}

// 考核里记的部门：DooTask 里还有就用最新名字，没有就用快照并标已删除
func (t *departmentTree) ref(id uint, snapshot string) *models.DepartmentRef {
	if d, ok := t.byID[id]; ok && id != 0 {
		return &models.DepartmentRef{ID: id, Name: d.Name}
	}
	return &models.DepartmentRef{ID: id, Name: snapshot, Deleted: true}
}

// ---------------------------------------------------------------- 成员

// 按 ID 取成员资料（缓存没有的一次最多 50 个去 users/basic 取）；取不到的不在结果里
func lookupUsers(token string, ids []uint) map[uint]models.Person {
	result := map[uint]models.Person{}
	missing := []uint{}
	for _, id := range ids {
		if id == 0 {
			continue
		}
		if _, done := result[id]; done {
			continue
		}
		if cached, ok := global.Cache.Get(userKeyPrefix + strconv.FormatUint(uint64(id), 10)); ok {
			result[id] = cached.(models.Person)
		} else if !slices.Contains(missing, id) {
			missing = append(missing, id)
		}
	}
	client := orgClient(token)
	for start := 0; start < len(missing); start += 50 {
		batch := missing[start:min(start+50, len(missing))]
		raw, _ := json.Marshal(batch)
		var users []dooUser
		if err := client.NewGetRequest("/api/users/basic", map[string]any{"userid": string(raw)}, &users); err != nil {
			continue
		}
		for _, u := range users {
			cacheUser(u)
			result[u.UserID] = u.person()
		}
	}
	return result
}

func lookupUser(token string, id uint) (models.Person, bool) {
	p, ok := lookupUsers(token, []uint{id})[id]
	return p, ok
}

func cacheUser(u dooUser) {
	global.Cache.Set(userKeyPrefix+strconv.FormatUint(uint64(u.UserID), 10), u.person(), orgCacheTTL)
}

// 分页把符合条件的成员取完（每页最多 100）
func searchAllUsers(token string, keys map[string]any) ([]dooUser, error) {
	client := orgClient(token)
	var users []dooUser
	for page := 1; ; page++ {
		var resp struct {
			Data     []dooUser `json:"data"`
			LastPage int       `json:"last_page"`
		}
		params := map[string]any{"page": page, "pagesize": 100}
		for k, v := range keys {
			params[fmt.Sprintf("keys[%s]", k)] = v
		}
		if err := client.NewGetRequest("/api/users/search", params, &resp); err != nil {
			return nil, err
		}
		for _, u := range resp.Data {
			cacheUser(u)
		}
		users = append(users, resp.Data...)
		if page >= resp.LastPage {
			return users, nil
		}
	}
}

// 某个部门的在职成员
func departmentMembers(token string, departmentID uint) ([]models.Person, error) {
	users, err := searchAllUsers(token, map[string]any{"departments": departmentID})
	if err != nil {
		return nil, err
	}
	people := make([]models.Person, 0, len(users))
	for _, u := range users {
		people = append(people, u.person())
	}
	return people, nil
}

// ---------------------------------------------------------------- HR

// HR 名单：安装时选的人；没选时是 DooTask 系统管理员
func hrUserList(token string) []uint {
	if len(hrUserIDs) > 0 {
		return hrUserIDs
	}
	if cached, ok := global.Cache.Get(adminUserIDsKey); ok {
		return cached.([]uint)
	}
	users, err := searchAllUsers(token, nil)
	if err != nil {
		return nil
	}
	admins := []uint{}
	for _, u := range users {
		if slices.Contains(u.Identity, "admin") {
			admins = append(admins, u.UserID)
		}
	}
	global.Cache.Set(adminUserIDsKey, admins, orgCacheTTL)
	return admins
}

// ---------------------------------------------------------------- 填充返回数据

// 收集一批记录里出现的人，一次取完资料，再按 ID 填上（取不到用快照姓名）
type peopleFiller struct {
	token  string
	ids    []uint
	people map[uint]models.Person
	tree   *departmentTree
}

func newPeopleFiller(token string) *peopleFiller {
	return &peopleFiller{token: token}
}

func (f *peopleFiller) want(ids ...uint) {
	f.ids = append(f.ids, ids...)
}

func (f *peopleFiller) load() {
	f.people = lookupUsers(f.token, f.ids)
	if tree, err := loadDepartments(f.token); err == nil {
		f.tree = tree
	} else {
		f.tree = &departmentTree{byID: map[uint]dooDepartment{}}
	}
}

func (f *peopleFiller) person(id uint, snapshot string) *models.Person {
	if p, ok := f.people[id]; ok {
		return &p
	}
	return &models.Person{ID: id, Name: snapshot}
}

func (f *peopleFiller) wantEvaluation(e *models.KPIEvaluation) {
	f.want(e.EmployeeID)
	if e.EvaluatorID != nil {
		f.want(*e.EvaluatorID)
	}
}

func (f *peopleFiller) fillEvaluation(e *models.KPIEvaluation) {
	e.Employee = f.person(e.EmployeeID, e.EmployeeName)
	e.Department = f.tree.ref(e.DepartmentID, e.DepartmentName)
	if e.EvaluatorID != nil {
		e.Evaluator = f.person(*e.EvaluatorID, e.EvaluatorName)
	}
}

func (f *peopleFiller) wantInvitation(inv *models.EvaluationInvitation) {
	f.want(inv.InviterID, inv.InviteeID)
	if inv.Evaluation.ID != 0 {
		f.wantEvaluation(&inv.Evaluation)
	}
}

func (f *peopleFiller) fillInvitation(inv *models.EvaluationInvitation) {
	inv.Inviter = f.person(inv.InviterID, inv.InviterName)
	inv.Invitee = f.person(inv.InviteeID, inv.InviteeName)
	if inv.Evaluation.ID != 0 {
		f.fillEvaluation(&inv.Evaluation)
	}
}

// 填好考核里的人和部门
func fillEvaluations(token string, list []models.KPIEvaluation) {
	f := newPeopleFiller(token)
	for i := range list {
		f.wantEvaluation(&list[i])
	}
	f.load()
	for i := range list {
		f.fillEvaluation(&list[i])
	}
}

func fillEvaluation(token string, e *models.KPIEvaluation) {
	f := newPeopleFiller(token)
	f.wantEvaluation(e)
	f.load()
	f.fillEvaluation(e)
}

func fillInvitations(token string, list []models.EvaluationInvitation) {
	f := newPeopleFiller(token)
	for i := range list {
		f.wantInvitation(&list[i])
	}
	f.load()
	for i := range list {
		f.fillInvitation(&list[i])
	}
}

func fillInvitation(token string, inv *models.EvaluationInvitation) {
	list := []models.EvaluationInvitation{*inv}
	fillInvitations(token, list)
	*inv = list[0]
}

// 评论人：UserID 为 0 且没有快照的是系统
func fillComments(token string, list []models.EvaluationComment) {
	f := newPeopleFiller(token)
	for _, c := range list {
		f.want(c.UserID)
	}
	f.people = lookupUsers(token, f.ids)
	for i := range list {
		if list[i].UserID != 0 || list[i].UserName != "" {
			list[i].User = f.person(list[i].UserID, list[i].UserName)
		}
	}
}
