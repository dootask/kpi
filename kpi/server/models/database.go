package models

import (
	"log"
	"os"
	"time"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

var DB *gorm.DB

// 新版的数据目录和库。和老版本的 db/kpi.db 分开，老库只读，退回老版本时原样可用。
const (
	DataDir = "db/v2"
	DBPath  = DataDir + "/kpi.db"
)

// 初始化数据库连接；新库第一次建好且有老库时，先把模板、绩效规则、系统设置带过来
func InitDB() {
	if err := os.MkdirAll(DataDir, 0755); err != nil {
		log.Fatal("创建数据目录失败:", err)
	}
	_, statErr := os.Stat(DBPath)
	fresh := os.IsNotExist(statErr)

	var err error
	DB, err = gorm.Open(sqlite.Open(DBPath), &gorm.Config{
		// 查不到记录是正常情况，不当错误打印
		Logger: logger.New(log.New(os.Stdout, "\r\n", log.LstdFlags), logger.Config{
			SlowThreshold:             200 * time.Millisecond,
			LogLevel:                  logger.Warn,
			IgnoreRecordNotFoundError: true,
			Colorful:                  false,
		}),
		DisableForeignKeyConstraintWhenMigrating: true,
	})
	if err != nil {
		log.Fatal("数据库连接失败:", err)
	}
	log.Println("数据库连接成功")

	if err := MigrateSchema(); err != nil {
		log.Fatal("数据库迁移失败:", err)
	}
	log.Println("数据库表迁移完成")

	openLegacyDB()
	if fresh && LegacyDB != nil {
		if err := importLegacyBasics(); err != nil {
			os.Remove(DBPath)
			log.Fatal("从老版本带入模板和规则失败:", err)
		}
		log.Println("已从老版本带入模板、绩效规则和系统设置")
	}
}

// 建表、补字段
func MigrateSchema() error {
	return DB.AutoMigrate(
		&KPITemplate{},
		&KPIItem{},
		&KPIEvaluation{},
		&KPIScore{},
		&EvaluationComment{},
		&EvaluationInvitation{},
		&InvitedScore{},
		&SystemSetting{},
		&PerformanceRule{},
		&LegacyRecord{},
		&LegacyEmployeeMapping{},
		&LegacyDepartmentMapping{},
	)
}

// 首次安装时写入示例考核模板和默认绩效规则
func CreateTestData() {
	var count int64
	DB.Model(&KPITemplate{}).Count(&count)
	if count == 0 {
		CreateTestDataForTemplate()
	}
	CreateTestDataForPerformanceRule()
}

// 创建测试数据（KPI模板及考核项目）
func CreateTestDataForTemplate() {
	templates := []KPITemplate{
		{Name: "技术岗位月度考核", Description: "适用于技术人员的月度绩效考核", Period: "monthly", Items: []KPIItem{
			{Name: "代码质量", Description: "代码规范性、可维护性评估", MaxScore: 20, Order: 1},
			{Name: "任务完成度", Description: "按时完成分配的开发任务", MaxScore: 25, Order: 2},
			{Name: "技术创新", Description: "技术方案创新和改进", MaxScore: 15, Order: 3},
			{Name: "团队协作", Description: "与团队成员的协作配合", MaxScore: 20, Order: 4},
			{Name: "学习成长", Description: "技术学习和个人提升", MaxScore: 20, Order: 5},
		}},
		{Name: "市场岗位季度考核", Description: "适用于市场人员的季度绩效考核", Period: "quarterly", Items: []KPIItem{
			{Name: "销售业绩", Description: "季度销售目标达成情况", MaxScore: 40, Order: 1},
			{Name: "客户维护", Description: "客户关系维护和满意度", MaxScore: 30, Order: 2},
			{Name: "市场活动", Description: "市场推广活动执行效果", MaxScore: 30, Order: 3},
		}},
		{Name: "管理岗位年度考核", Description: "适用于管理人员的年度绩效考核", Period: "yearly", Items: []KPIItem{
			{Name: "团队管理", Description: "团队建设和人员管理", MaxScore: 30, Order: 1},
			{Name: "业务发展", Description: "部门业务发展和目标达成", MaxScore: 35, Order: 2},
			{Name: "战略规划", Description: "部门战略规划和执行", MaxScore: 35, Order: 3},
		}},
	}

	// 考核项目随模板一起建，挂在实际生成的模板 ID 上
	for i := range templates {
		DB.Create(&templates[i])
	}
}

// 创建测试数据（绩效规则）
func CreateTestDataForPerformanceRule() {
	var count int64
	DB.Model(&PerformanceRule{}).Count(&count)
	if count > 0 {
		return
	}

	defaultRule := DefaultPerformanceRule()
	DB.Create(&defaultRule)
}
