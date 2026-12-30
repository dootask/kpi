package handlers

import (
	"net/http"
	"strconv"

	"dootask-kpi-server/models"

	"github.com/gin-gonic/gin"
)

type commentRequest struct {
	Content   string `json:"content" binding:"required"`
	IsPrivate bool   `json:"is_private"`
}

// 获取评估评论列表：公开评论和自己的私有评论
func GetEvaluationComments(c *gin.Context) {
	evaluationID := c.Param("id")
	evalID, err := strconv.ParseUint(evaluationID, 10, 32)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "无效的评估ID"})
		return
	}

	var evaluation models.KPIEvaluation
	if err := models.DB.First(&evaluation, evalID).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "评估记录不存在"})
		return
	}
	if !canViewEvaluation(c, &evaluation) {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权限查看此评估的评论"})
		return
	}

	userID := c.GetUint("user_id")

	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	pageSize, _ := strconv.Atoi(c.DefaultQuery("pageSize", "10"))
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 50 {
		pageSize = 10
	}

	query := models.DB.Model(&models.EvaluationComment{}).
		Where("evaluation_id = ? AND (is_private = ? OR user_id = ?)", evaluationID, false, userID)

	var total int64
	if err := query.Count(&total).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "获取评论总数失败"})
		return
	}

	var comments []models.EvaluationComment
	if err := query.Order("created_at DESC").Offset((page - 1) * pageSize).Limit(pageSize).Find(&comments).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "获取评论失败"})
		return
	}
	fillComments(c.GetString("dootask_token"), comments)

	totalPages := int((total + int64(pageSize) - 1) / int64(pageSize))
	c.JSON(http.StatusOK, gin.H{
		"message":    "获取评论成功",
		"data":       comments,
		"total":      total,
		"page":       page,
		"pageSize":   pageSize,
		"totalPages": totalPages,
		"hasNext":    page < totalPages,
		"hasPrev":    page > 1,
	})
}

// 创建评论
func CreateEvaluationComment(c *gin.Context) {
	var req commentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	var evaluation models.KPIEvaluation
	if err := models.DB.First(&evaluation, c.Param("id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "评估记录不存在"})
		return
	}
	if !canViewEvaluation(c, &evaluation) {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权限评论此评估"})
		return
	}

	comment := models.EvaluationComment{
		EvaluationID: evaluation.ID,
		UserID:       c.GetUint("user_id"),
		UserName:     c.GetString("user_name"),
		Content:      req.Content,
		IsPrivate:    req.IsPrivate,
	}
	if err := models.DB.Create(&comment).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "创建评论失败"})
		return
	}
	comment.User = &currentIdentity(c).Person

	c.JSON(http.StatusCreated, gin.H{
		"message": "评论创建成功",
		"data":    comment,
	})
}

// 取自己的评论；不存在或不是自己的，写好错误响应并返回 false
func ownComment(c *gin.Context, action string) (models.EvaluationComment, bool) {
	var comment models.EvaluationComment
	if err := models.DB.First(&comment, c.Param("comment_id")).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "评论不存在"})
		return comment, false
	}
	if comment.UserID != c.GetUint("user_id") {
		c.JSON(http.StatusForbidden, gin.H{"error": "无权限" + action + "此评论"})
		return comment, false
	}
	return comment, true
}

// 更新评论（只有作者能改）
func UpdateEvaluationComment(c *gin.Context) {
	var req commentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	comment, ok := ownComment(c, "编辑")
	if !ok {
		return
	}

	comment.Content = req.Content
	comment.IsPrivate = req.IsPrivate
	comment.UserName = c.GetString("user_name")
	if err := models.DB.Save(&comment).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "更新评论失败"})
		return
	}
	comment.User = &currentIdentity(c).Person

	c.JSON(http.StatusOK, gin.H{
		"message": "评论更新成功",
		"data":    comment,
	})
}

// 删除评论（只有作者能删）
func DeleteEvaluationComment(c *gin.Context) {
	comment, ok := ownComment(c, "删除")
	if !ok {
		return
	}
	if err := models.DB.Delete(&comment).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "删除评论失败"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "评论删除成功",
	})
}
