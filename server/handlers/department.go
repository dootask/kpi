package handlers

import (
	"net/http"
	"strconv"

	"dootask-kpi-server/models"

	"github.com/gin-gonic/gin"
)

// 部门和成员都在 DooTask，这里只转给前端用（发起考核选人选部门、迁移时对部门）

// GetDepartments DooTask 部门列表（含上级、负责人、人数）
func GetDepartments(c *gin.Context) {
	tree, err := loadDepartments(c.GetString("dootask_token"))
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "读取 DooTask 部门失败"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": tree.list})
}

// GetDepartmentMembers 某个部门的在职成员
func GetDepartmentMembers(c *gin.Context) {
	id, err := strconv.ParseUint(c.Param("id"), 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "无效的部门ID"})
		return
	}
	members, err := departmentMembers(c.GetString("dootask_token"), uint(id))
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "读取 DooTask 成员失败"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"data": members})
}

// GetUsers 按 ID 取成员资料（含所在部门）：ids=1,2,3，取不到的不返回
func GetUsers(c *gin.Context) {
	ids := parseIDList(c.Query("ids"))
	found := lookupUsers(c.GetString("dootask_token"), ids)
	people := make([]models.Person, 0, len(found))
	for _, id := range ids {
		if p, ok := found[id]; ok {
			people = append(people, p)
			delete(found, id)
		}
	}
	c.JSON(http.StatusOK, gin.H{"data": people})
}
