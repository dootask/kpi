package models

import (
	"log"
	"os"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// 老版本（0.x，KPI 自己管员工和部门）的库。新版只读打开、从不改它：退回老版本时数据原样都在。
const LegacyDBPath = "db/kpi.db"

// 老库的只读连接；没有老库时为 nil
var LegacyDB *gorm.DB

// 老库里的记录迁到新库后对应的新 ID：template 模板、item 考核项目、evaluation 考核。
// 迁过的不再迁；退回老版本又新增的，再升级回来时只迁新增的。
type LegacyRecord struct {
	Kind     string `gorm:"primaryKey"`
	LegacyID uint   `gorm:"primaryKey"`
	NewID    uint
}

// 迁移页里 HR 手动指定的对应关系；自动对上的不存

// 老员工 → DooTask 成员
type LegacyEmployeeMapping struct {
	LegacyID uint   `json:"legacy_id" gorm:"primaryKey"`
	UserID   uint   `json:"user_id"` // 对应的 DooTask 用户 ID
	Status   string `json:"status"`  // manual 手动指定、skipped 不迁移
}

// 老部门 → DooTask 部门；DepartmentID 为 0 表示保留为历史部门（只留名字）
type LegacyDepartmentMapping struct {
	LegacyID     uint `json:"legacy_id" gorm:"primaryKey"`
	DepartmentID uint `json:"department_id"`
}

// 有老库（带员工表）就只读打开
func openLegacyDB() {
	if _, err := os.Stat(LegacyDBPath); err != nil {
		return
	}
	db, err := gorm.Open(sqlite.Open("file:"+LegacyDBPath+"?mode=ro"), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Warn),
	})
	if err != nil {
		log.Println("老版本数据库打不开，跳过迁移:", err)
		return
	}
	if !db.Migrator().HasTable("employees") {
		if sqlDB, err := db.DB(); err == nil {
			sqlDB.Close()
		}
		return
	}
	LegacyDB = db
	log.Println("发现老版本数据库（只读）:", LegacyDBPath)
}

// 新库第一次建好时，把老库里和人无关的数据（模板、绩效规则、系统设置）带过来
func importLegacyBasics() error {
	return DB.Transaction(func(tx *gorm.DB) error {
		var items []KPIItem
		if err := LegacyDB.Order("template_id, id").Find(&items).Error; err != nil {
			return err
		}
		var templateIDs []uint
		if err := LegacyDB.Model(&KPITemplate{}).Order("id").Pluck("id", &templateIDs).Error; err != nil {
			return err
		}
		for _, id := range templateIDs {
			if _, err := LegacyTemplateID(tx, id); err != nil {
				return err
			}
		}
		for _, item := range items {
			if _, err := LegacyItemID(tx, item.ID); err != nil {
				return err
			}
		}

		var rules []PerformanceRule
		if err := LegacyDB.Order("id").Find(&rules).Error; err != nil {
			return err
		}
		for _, rule := range rules {
			rule.ID = 0
			if err := tx.Create(&rule).Error; err != nil {
				return err
			}
		}

		// 账号相关的设置新版没有了
		var settings []SystemSetting
		if err := LegacyDB.Where("key NOT IN ?", []string{"allow_registration", "system_mode"}).Find(&settings).Error; err != nil {
			return err
		}
		for _, setting := range settings {
			setting.ID = 0
			if err := tx.Create(&setting).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

func legacyNewID(tx *gorm.DB, kind string, legacyID uint) (uint, bool) {
	var record LegacyRecord
	if tx.Where("kind = ? AND legacy_id = ?", kind, legacyID).Limit(1).Find(&record).RowsAffected == 0 {
		return 0, false
	}
	return record.NewID, true
}

func saveLegacyRecord(tx *gorm.DB, kind string, legacyID, newID uint) error {
	return tx.Create(&LegacyRecord{Kind: kind, LegacyID: legacyID, NewID: newID}).Error
}

// MigratedLegacyEvaluations 已经迁过来的老考核 ID
func MigratedLegacyEvaluations() map[uint]bool {
	var ids []uint
	DB.Model(&LegacyRecord{}).Where("kind = ?", "evaluation").Pluck("legacy_id", &ids)
	migrated := make(map[uint]bool, len(ids))
	for _, id := range ids {
		migrated[id] = true
	}
	return migrated
}

// SaveLegacyEvaluation 记下老考核迁过来了
func SaveLegacyEvaluation(tx *gorm.DB, legacyID, newID uint) error {
	return saveLegacyRecord(tx, "evaluation", legacyID, newID)
}

// LegacyTemplateID 老模板在新库里的 ID，还没带过来的现在复制一份（不含考核项目，项目用到时再带）
func LegacyTemplateID(tx *gorm.DB, legacyID uint) (uint, error) {
	if id, ok := legacyNewID(tx, "template", legacyID); ok {
		return id, nil
	}
	var template KPITemplate
	if err := LegacyDB.First(&template, legacyID).Error; err != nil {
		return 0, err
	}
	active := template.IsActive
	template.ID = 0
	if err := tx.Create(&template).Error; err != nil {
		return 0, err
	}
	// is_active 默认为 true，停用的要另外写
	if !active {
		if err := tx.Model(&template).Update("is_active", false).Error; err != nil {
			return 0, err
		}
	}
	return template.ID, saveLegacyRecord(tx, "template", legacyID, template.ID)
}

// LegacyItemID 老考核项目在新库里的 ID，还没带过来的现在复制到对应的模板下
func LegacyItemID(tx *gorm.DB, legacyID uint) (uint, error) {
	if id, ok := legacyNewID(tx, "item", legacyID); ok {
		return id, nil
	}
	var item KPIItem
	if err := LegacyDB.First(&item, legacyID).Error; err != nil {
		return 0, err
	}
	templateID, err := LegacyTemplateID(tx, item.TemplateID)
	if err != nil {
		return 0, err
	}
	item.ID = 0
	item.TemplateID = templateID
	if err := tx.Omit("Template").Create(&item).Error; err != nil {
		return 0, err
	}
	return item.ID, saveLegacyRecord(tx, "item", legacyID, item.ID)
}
