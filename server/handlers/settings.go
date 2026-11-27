package handlers

import (
	"dootask-kpi-server/models"
)

// 获取单个设置项（供其他组件使用）
func GetSetting(key string) (string, error) {
	var setting models.SystemSetting
	if err := models.DB.Where("key = ?", key).First(&setting).Error; err != nil {
		return "", err
	}
	return setting.Value, nil
}

// 设置单个设置项（供其他组件使用）
func SetSetting(key, value, settingType string) error {
	var setting models.SystemSetting

	// 先查找是否存在
	if err := models.DB.Where("key = ?", key).First(&setting).Error; err != nil {
		// 如果不存在，创建新的设置
		setting = models.SystemSetting{
			Key:   key,
			Value: value,
			Type:  settingType,
		}
		return models.DB.Create(&setting).Error
	} else {
		// 如果存在，更新值
		setting.Value = value
		if settingType != "" {
			setting.Type = settingType
		}
		return models.DB.Save(&setting).Error
	}
}
