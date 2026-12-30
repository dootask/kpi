import {
  CsvTableTool,
  IdMaskValidatorTool,
  PomodoroTimerTool,
  RmbUppercaseTool,
  TextCleanerTool,
} from '@/tools/office-tools'
import {
  ImageCompressorTool,
  ImageConverterTool,
  ImageCropperTool,
  ImageWatermarkStitchTool,
  QrCodecTool,
} from '@/tools/image-tools'
import {
  HtmlMarkdownTool,
  JsonFormatterTool,
  SqlFormatterTool,
  TextDiffTool,
  YamlJsonTool,
} from '@/tools/dev-tools'
import {
  CronParserTool,
  RegexTesterTool,
  TextStatsCaseTool,
  TimestampConverterTool,
} from '@/tools/regex-time-tools'
import {
  Base64CodecTool,
  HashHmacTool,
  IdPasswordGenTool,
  JwtInspectorTool,
  UrlCodecTool,
} from '@/tools/security-tools'
import {
  CidrCalculatorTool,
  ColorConverterTool,
  HttpReferenceTool,
  UnitBaseConverterTool,
} from '@/tools/design-network-tools'
import type { ToolId, ToolRuntimeContext } from '@/lib/types'

export function ToolRenderer({
  toolId,
  ctx,
}: {
  toolId: ToolId
  ctx: ToolRuntimeContext
}) {
  switch (toolId) {
    // Office & Productivity (5)
    case 'csv-table-tool':
      return <CsvTableTool ctx={ctx} />
    case 'rmb-uppercase':
      return <RmbUppercaseTool ctx={ctx} />
    case 'id-mask-validator':
      return <IdMaskValidatorTool ctx={ctx} />
    case 'text-cleaner':
      return <TextCleanerTool ctx={ctx} />
    case 'pomodoro-timer':
      return <PomodoroTimerTool />
    // Image & Media (5)
    case 'image-compressor':
      return <ImageCompressorTool ctx={ctx} />
    case 'image-cropper':
      return <ImageCropperTool />
    case 'image-converter':
      return <ImageConverterTool />
    case 'image-watermark-stitch':
      return <ImageWatermarkStitchTool />
    case 'qr-codec':
      return <QrCodecTool ctx={ctx} />
    // Dev & Formatting (5)
    case 'json-formatter':
      return <JsonFormatterTool ctx={ctx} />
    case 'yaml-json':
      return <YamlJsonTool ctx={ctx} />
    case 'sql-formatter':
      return <SqlFormatterTool ctx={ctx} />
    case 'text-diff':
      return <TextDiffTool ctx={ctx} />
    case 'html-markdown':
      return <HtmlMarkdownTool ctx={ctx} />
    // Regex & Time (4)
    case 'regex-tester':
      return <RegexTesterTool ctx={ctx} />
    case 'cron-parser':
      return <CronParserTool ctx={ctx} />
    case 'timestamp-converter':
      return <TimestampConverterTool ctx={ctx} />
    case 'text-stats-case':
      return <TextStatsCaseTool />
    // Encoding & Security (5)
    case 'jwt-inspector':
      return <JwtInspectorTool ctx={ctx} />
    case 'base64-codec':
      return <Base64CodecTool ctx={ctx} />
    case 'url-codec':
      return <UrlCodecTool ctx={ctx} />
    case 'id-password-gen':
      return <IdPasswordGenTool />
    case 'hash-hmac':
      return <HashHmacTool />
    // Design & Network (4)
    case 'color-converter':
      return <ColorConverterTool ctx={ctx} />
    case 'unit-base-converter':
      return <UnitBaseConverterTool />
    case 'cidr-calculator':
      return <CidrCalculatorTool ctx={ctx} />
    case 'http-reference':
      return <HttpReferenceTool />
  }
}
