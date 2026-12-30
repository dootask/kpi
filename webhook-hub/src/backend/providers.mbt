///|
/// Built-in provider sample definitions (all 10 templates) used by the live test simulator endpoint.

///|
pub(all) struct ProviderSampleDef {
  key : String
  headers : Map[String, String]
  payload_json : String
}

///|
fn make_sample(
  key : String,
  header_pair : (String, String)?,
  payload_json : String,
) -> ProviderSampleDef {
  let headers : Map[String, String] = Map([])
  if header_pair is Some((k, v)) {
    headers[k] = v
  }
  { key, headers, payload_json }
}

///|
pub fn get_provider_samples(provider : String) -> Array[ProviderSampleDef] {
  match provider {
    "github" =>
      [
        make_sample(
          "github-pr-merged",
          Some(("X-GitHub-Event", "pull_request")),
          "{\"action\":\"closed\",\"number\":418,\"pull_request\":{\"title\":\"feat(auth): support OIDC SSO login flow\",\"merged\":true,\"state\":\"closed\",\"html_url\":\"https://github.com/acme/core/pull/418\",\"body\":\"新增 OIDC 单点登录支持，补齐回调校验与单元测试。\",\"base\":{\"ref\":\"main\"},\"head\":{\"ref\":\"feat/oidc-sso\"},\"user\":{\"login\":\"kuaifan\"}},\"repository\":{\"full_name\":\"acme/core\",\"html_url\":\"https://github.com/acme/core\"},\"sender\":{\"login\":\"kuaifan\"}}",
        ),
        make_sample(
          "github-push-main",
          Some(("X-GitHub-Event", "push")),
          "{\"ref\":\"refs/heads/main\",\"compare\":\"https://github.com/acme/core/compare/a1b2c3d...e4f5g6h\",\"pusher\":{\"name\":\"chenyu\"},\"repository\":{\"full_name\":\"acme/core\",\"html_url\":\"https://github.com/acme/core\"},\"head_commit\":{\"id\":\"e4f5g6h7i8\",\"message\":\"fix(webhook): optimize retry backoff interval\",\"url\":\"https://github.com/acme/core/commit/e4f5g6h7i8\"},\"commits\":[{\"id\":\"e4f5g6h7i8\",\"message\":\"fix(webhook): optimize retry backoff interval\"},{\"id\":\"d3c2b1a0f9\",\"message\":\"chore: update lockfile\"}]}",
        ),
        make_sample(
          "github-workflow-failed",
          Some(("X-GitHub-Event", "workflow_run")),
          "{\"action\":\"completed\",\"workflow_run\":{\"name\":\"Build & Release Docker Image\",\"conclusion\":\"failure\",\"status\":\"completed\",\"head_branch\":\"main\",\"html_url\":\"https://github.com/acme/core/actions/runs/9823411\",\"actor\":{\"login\":\"ci-bot\"}},\"repository\":{\"full_name\":\"acme/core\"},\"sender\":{\"login\":\"ci-bot\"}}",
        ),
      ]
    "gitlab" =>
      [
        make_sample(
          "gitlab-mr-opened",
          Some(("X-Gitlab-Event", "Merge Request Hook")),
          "{\"object_kind\":\"merge_request\",\"user\":{\"name\":\"林晨\",\"username\":\"linchen\"},\"project\":{\"path_with_namespace\":\"platform/payment-service\"},\"object_attributes\":{\"iid\":89,\"title\":\"修复支付回调并发幂等锁超时问题\",\"action\":\"open\",\"state\":\"opened\",\"source_branch\":\"fix/pay-lock\",\"target_branch\":\"main\",\"url\":\"https://gitlab.example.com/platform/payment-service/-/merge_requests/89\",\"description\":\"将分布式锁续期从 5s 调整为 15s，补充重试日志。\"}}",
        ),
        make_sample(
          "gitlab-pipeline-failed",
          Some(("X-Gitlab-Event", "Pipeline Hook")),
          "{\"object_kind\":\"pipeline\",\"user\":{\"name\":\"周敏\",\"username\":\"zhoumin\"},\"project\":{\"path_with_namespace\":\"platform/payment-service\",\"web_url\":\"https://gitlab.example.com/platform/payment-service\"},\"object_attributes\":{\"id\":5021,\"ref\":\"release/2.4\",\"status\":\"failed\",\"duration\":184}}",
        ),
      ]
    "gitea" =>
      [
        make_sample(
          "gitea-release",
          Some(("X-Gitea-Event", "release")),
          "{\"action\":\"published\",\"release\":{\"tag_name\":\"v1.4.2\",\"name\":\"v1.4.2 稳定性与性能更新\",\"body\":\"优化消息队列消费吞吐，修复若干边界告警。\",\"html_url\":\"https://git.internal/infra/gateway/releases/tag/v1.4.2\"},\"repository\":{\"full_name\":\"infra/gateway\"},\"sender\":{\"login\":\"ops-bot\"}}",
        ),
      ]
    "sentry" =>
      [
        make_sample(
          "sentry-prod-error",
          Some(("Sentry-Hook-Resource", "event_alert")),
          "{\"action\":\"triggered\",\"project\":\"checkout-api\",\"level\":\"error\",\"culprit\":\"src/services/payment.ts in chargeOrder\",\"url\":\"https://sentry.example.com/organizations/acme/issues/77123/\",\"event\":{\"event_id\":\"9f8e7d6c5b4a\",\"title\":\"TypeError: Cannot read properties of undefined (reading \\\"transactionId\\\")\",\"level\":\"error\",\"environment\":\"production\",\"release\":\"checkout-api@2.18.0\",\"exception\":{\"values\":[{\"type\":\"TypeError\",\"value\":\"Cannot read properties of undefined (reading \\\"transactionId\\\")\",\"stacktrace\":{\"frames\":[{\"filename\":\"src/routes/pay.ts\",\"function\":\"handlePayCallback\",\"lineno\":88},{\"filename\":\"src/services/payment.ts\",\"function\":\"chargeOrder\",\"lineno\":142}]}}]}}}",
        ),
      ]
    "prometheus" =>
      [
        make_sample(
          "prom-cpu-firing",
          None,
          "{\"version\":\"4\",\"status\":\"firing\",\"receiver\":\"platform-ops\",\"externalURL\":\"https://alertmanager.example.com/#/alerts\",\"groupLabels\":{\"alertname\":\"HighNodeCPU\",\"cluster\":\"prod-cn-east\"},\"commonLabels\":{\"severity\":\"critical\",\"service\":\"k8s-node\"},\"commonAnnotations\":{\"summary\":\"生产集群 2 台节点 CPU 使用率持续 5 分钟超过 92%\"},\"alerts\":[{\"status\":\"firing\",\"labels\":{\"alertname\":\"HighNodeCPU\",\"instance\":\"10.0.12.21:9100\",\"severity\":\"critical\"},\"annotations\":{\"summary\":\"节点 10.0.12.21 CPU 使用率达到 95.4%\"}},{\"status\":\"firing\",\"labels\":{\"alertname\":\"HighNodeCPU\",\"instance\":\"10.0.12.22:9100\",\"severity\":\"critical\"},\"annotations\":{\"summary\":\"节点 10.0.12.22 CPU 使用率达到 93.1%\"}}]}",
        ),
        make_sample(
          "prom-resolved",
          None,
          "{\"version\":\"4\",\"status\":\"resolved\",\"receiver\":\"platform-ops\",\"externalURL\":\"https://alertmanager.example.com/#/alerts\",\"groupLabels\":{\"alertname\":\"HighNodeCPU\",\"cluster\":\"prod-cn-east\"},\"commonLabels\":{\"severity\":\"critical\",\"service\":\"k8s-node\"},\"commonAnnotations\":{\"summary\":\"生产集群节点 CPU 使用率已恢复至正常水位\"},\"alerts\":[{\"status\":\"resolved\",\"labels\":{\"alertname\":\"HighNodeCPU\",\"instance\":\"10.0.12.21:9100\",\"severity\":\"critical\"},\"annotations\":{\"summary\":\"节点 10.0.12.21 CPU 已降至 38.2%\"}}]}",
        ),
      ]
    "jenkins" =>
      [
        make_sample(
          "jenkins-build-failure",
          None,
          "{\"name\":\"acme-backend-prod\",\"url\":\"job/acme-backend-prod/\",\"build\":{\"full_url\":\"https://jenkins.example.com/job/acme-backend-prod/128/\",\"number\":128,\"phase\":\"FINALIZED\",\"status\":\"FAILURE\",\"scm\":{\"branch\":\"origin/main\",\"commit\":\"8f3a91c2\"},\"notes\":\"Unit test suite failed in PaymentServiceTest (2 failed)\"}}",
        ),
        make_sample(
          "jenkins-build-success",
          None,
          "{\"name\":\"acme-web-release\",\"build\":{\"full_url\":\"https://jenkins.example.com/job/acme-web-release/85/\",\"number\":85,\"phase\":\"COMPLETED\",\"status\":\"SUCCESS\",\"scm\":{\"branch\":\"release/3.2\"}}}",
        ),
      ]
    "yunxiao" =>
      [
        make_sample(
          "yunxiao-pipeline-fail",
          Some(("X-Yunxiao-Event", "pipeline")),
          "{\"event\":\"pipeline\",\"pipeline\":{\"name\":\"生产环境灰度发布流水线\",\"url\":\"https://flow.aliyun.com/pipelines/88231/current\"},\"task\":{\"stageName\":\"镜像构建与部署\",\"status\":\"FAILED\",\"executorName\":\"林晨\",\"branch\":\"main\",\"message\":\"容器健康检查超时（120s）\"}}",
        ),
        make_sample(
          "yunxiao-mr-opened",
          Some(("X-Yunxiao-Event", "merge_request")),
          "{\"object_kind\":\"merge_request\",\"user\":{\"name\":\"陈宇\"},\"repository\":{\"name\":\"order-center\"},\"object_attributes\":{\"iid\":56,\"title\":\"优化订单分库分表路由性能\",\"action\":\"open\",\"state\":\"opened\",\"target_branch\":\"main\",\"url\":\"https://codeup.aliyun.com/acme/order-center/change/56\",\"description\":\"减少慢 SQL 查询耗时 45%\"}}",
        ),
      ]
    "aliyun_cms" =>
      [
        make_sample(
          "aliyun-cms-critical",
          None,
          "{\"alertName\":\"ECS-生产集群CPU使用率告警\",\"alertState\":\"ALERT\",\"triggerLevel\":\"CRITICAL\",\"metricName\":\"cpu_total\",\"instanceName\":\"ecs-prod-api-01 (i-bp18x9k2a)\",\"curValue\":\"96.8%\",\"expression\":\"$Average >= 90%\",\"namespace\":\"acs_ecs_dashboard\"}",
        ),
        make_sample(
          "aliyun-cms-ok",
          None,
          "{\"alertName\":\"ECS-生产集群CPU使用率告警\",\"alertState\":\"OK\",\"triggerLevel\":\"INFO\",\"metricName\":\"cpu_total\",\"instanceName\":\"ecs-prod-api-01 (i-bp18x9k2a)\",\"curValue\":\"32.4%\",\"expression\":\"$Average >= 90%\"}",
        ),
      ]
    "tencent_monitor" =>
      [
        make_sample(
          "tencent-monitor-firing",
          None,
          "{\"sessionId\":\"sess_tc_99201\",\"alarmStatus\":\"1\",\"alarmType\":\"metric\",\"alarmObjInfo\":{\"region\":\"ap-guangzhou\",\"namespace\":\"qce/cdb\",\"appId\":\"1251000001\",\"dimensions\":{\"unInstanceId\":\"cdb-prod-01\",\"objName\":\"核心交易主库 (cdb-prod-01)\"}},\"alarmPolicyInfo\":{\"policyId\":\"policy-8x9k\",\"policyName\":\"核心 MySQL 连接数高水位告警\",\"policyTypeCname\":\"云数据库 MySQL\",\"conditions\":{\"metricName\":\"threads_connected\",\"metricShowName\":\"当前打开连接数\",\"calcType\":\">\",\"calcValue\":\"1500\",\"currentValue\":\"1842\",\"unit\":\"个\"}}}",
        ),
      ]
    _ =>
      [
        make_sample(
          "generic-deploy",
          None,
          "{\"event\":\"deploy.succeeded\",\"title\":\"ERP 后端 v3.12.0 已成功发布至生产环境\",\"summary\":\"镜像 sha256:88a9bc 已完成灰度切流，健康检查全部通过（耗时 42s）。\",\"actor\":\"release-bot\",\"repo\":\"erp-backend\",\"branch\":\"main\",\"severity\":\"info\",\"status\":\"succeeded\",\"url\":\"https://deploy.example.com/releases/3120\"}",
        ),
      ]
  }
}

///|
pub fn find_provider_sample(
  provider : String,
  sample_key : String?,
) -> ProviderSampleDef {
  let samples = get_provider_samples(provider)
  if sample_key is Some(k) && k != "" {
    for s in samples {
      if s.key == k {
        return s
      }
    }
  }
  samples[0]
}
