from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor


OUT = "docs/智能路锥小程序功能总结.docx"


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_text(cell, text, bold=False):
    cell.text = ""
    p = cell.paragraphs[0]
    run = p.add_run(text)
    run.bold = bold
    run.font.name = "Microsoft YaHei"
    run._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    run.font.size = Pt(9.5)
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER


def add_bullet(doc, text, level=0):
    p = doc.add_paragraph(style="List Bullet")
    p.paragraph_format.left_indent = Cm(0.7 + level * 0.5)
    p.paragraph_format.first_line_indent = Cm(-0.3)
    run = p.add_run(text)
    run.font.name = "Microsoft YaHei"
    run._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    run.font.size = Pt(10.5)
    return p


def add_heading(doc, text, level):
    p = doc.add_heading(text, level=level)
    for run in p.runs:
        run.font.name = "Microsoft YaHei"
        run._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        run.font.color.rgb = RGBColor(0x1F, 0x4D, 0x78) if level > 1 else RGBColor(0x2E, 0x74, 0xB5)
    return p


def add_para(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.line_spacing = 1.15
    run = p.add_run(text)
    run.font.name = "Microsoft YaHei"
    run._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    run.font.size = Pt(10.5)
    return p


def add_table(doc, headers, rows, widths=None):
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.style = "Table Grid"
    for idx, header in enumerate(headers):
      cell = table.rows[0].cells[idx]
      set_cell_text(cell, header, bold=True)
      set_cell_shading(cell, "E8EEF5")
    for row in rows:
        cells = table.add_row().cells
        for idx, value in enumerate(row):
            set_cell_text(cells[idx], str(value))
    if widths:
        for row in table.rows:
            for idx, width in enumerate(widths):
                row.cells[idx].width = Cm(width)
    doc.add_paragraph()
    return table


doc = Document()
section = doc.sections[0]
section.page_width = Cm(21.59)
section.page_height = Cm(27.94)
for side in ("top_margin", "bottom_margin", "left_margin", "right_margin"):
    setattr(section, side, Cm(2.54))

styles = doc.styles
styles["Normal"].font.name = "Microsoft YaHei"
styles["Normal"]._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
styles["Normal"].font.size = Pt(10.5)

title = doc.add_paragraph()
title.alignment = WD_ALIGN_PARAGRAPH.CENTER
title_run = title.add_run("智能路锥控制系统小程序功能总结")
title_run.font.name = "Microsoft YaHei"
title_run._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
title_run.font.size = Pt(22)
title_run.bold = True
title_run.font.color.rgb = RGBColor(0x0B, 0x25, 0x45)

sub = doc.add_paragraph()
sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
sub_run = sub.add_run("基于 apps/wechat-miniprogram 当前代码结构整理")
sub_run.font.name = "Microsoft YaHei"
sub_run._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
sub_run.font.size = Pt(10.5)
sub_run.font.color.rgb = RGBColor(0x66, 0x66, 0x66)

add_heading(doc, "一、整体定位", 1)
add_para(doc, "该小程序面向智慧交通锥的现场布设、状态监测、设备绑定和远程/近场控制场景。当前代码包含首页态势展示、连接新设备、控制中心、设备管理中心四个正式页面，并预留了日志页文件但未在 app.json 注册。")
add_para(doc, "系统使用本地 mock 数据展示 G50 沪渝高速临时封道任务，同时在设备数据层接入真实 BLE 扫描、连接、通知监听、状态同步和控制指令写入能力；公网 5G/4G GPS 设备目前以模拟扫描与绑定流程呈现。")

add_heading(doc, "二、页面与模块总览", 1)
add_table(
    doc,
    ["模块", "页面路径", "核心用途", "主要能力"],
    [
        ["首页", "pages/index/index", "施工任务态势与地图监控", "任务信息、在线统计、异常告警、地图详情、应急模式、连接入口"],
        ["连接新设备", "pages/connect/connect", "硬件发现与入网绑定", "BLE 与 5G/4G GPS 通道选择、扫描、设备选择、绑定、绑定结果保存"],
        ["控制中心", "pages/control/control", "全线或单设备控制", "警示模式、灯光、声音、单设备精调、BLE 指令下发、设备选择筛选"],
        ["设备管理中心", "pages/devices/devices", "设备清单与运行状态管理", "搜索、状态/区域筛选、排序、展开详情、单设备控制跳转、链路诊断、蓝牙绑定"],
        ["日志页", "pages/logs/logs", "本地日志展示", "读取 wx storage 中 logs 并格式化显示；当前未注册到 app.json"],
    ],
    widths=[2.8, 4.0, 4.0, 6.2],
)

add_heading(doc, "三、首页功能", 1)
add_bullet(doc, "任务概览：展示当前封道任务名称、道路、桩号区间、方向、时间、当前警示模式、在线设备数和告警数量。")
add_bullet(doc, "地图态势：以示意地图方式展示施工区、缓冲区、应急车道、路锥点位和方向信息；支持展开地图详情。")
add_bullet(doc, "路锥状态识别：根据在线状态、电量、倾倒、位置偏移等字段显示不同图标和状态标签，包括正常、离线、低电量、倾倒异常、位置偏移、定位中。")
add_bullet(doc, "实时 GPS 融合：当启用真实 BLE 且存在设备 GPS 数据时，首页会用全局 deviceGpsData 覆盖 mock 路锥状态，支持经纬度、定位状态、电量、在线状态更新。")
add_bullet(doc, "告警处理：低电量、倾倒、位置偏移等统计卡片可打开处理面板，展示告警等级、类型、设备编号、位置、时间和建议动作。")
add_bullet(doc, "告警联动地图：告警面板可跳转到地图并高亮对应设备，地图详情可切换全部设备、异常设备、分组显示、施工区域图层。")
add_bullet(doc, "设备详情：点击地图路锥可打开设备详情，查看状态、电量、姿态、定位、模式、信号、分组和更新时间，并可进入单设备控制。")
add_bullet(doc, "快捷操作：提供一键警示、静音模式、结束任务、刷新定位和应急模式。应急模式会写入全局 warningMode 并同步到本地存储。")
add_bullet(doc, "连接入口：首页提供“连接新设备”卡片，进入蓝牙 / 5G/4G GPS 双链路绑定流程。")

add_heading(doc, "四、连接新设备功能", 1)
add_bullet(doc, "双通道选择：支持“蓝牙 BLE”和“5G/4G GPS 网络”两个发现与绑定入口。")
add_bullet(doc, "四步绑定流程：扫描硬件、选择设备、写入绑定、完成入网，页面会根据扫描和绑定状态更新进度。")
add_bullet(doc, "BLE 扫描：调用 deviceData.scanBluetoothDevices，真实模式下打开蓝牙适配器并扫描名称包含 ESP_GPS_BLE 或 ESP_GPS 的设备。")
add_bullet(doc, "公网设备扫描：调用 scanNetworkDevices，当前返回 5G/NB-IoT 模拟设备，展示设备名、RSSI、在线方式、IMEI 和入网状态。")
add_bullet(doc, "设备绑定：BLE 绑定会走真实 BLE 连接流程；公网绑定当前为模拟写入。绑定结果保存到 wx.setStorageSync('lastBoundDevice')。")
add_bullet(doc, "绑定后跳转：BLE 绑定成功后短延迟返回首页，用于展示新设备连接后的状态。")
add_bullet(doc, "异常反馈：扫描或绑定失败时显示对应失败状态和 toast 提示。")

add_heading(doc, "五、控制中心功能", 1)
add_bullet(doc, "控制范围切换：可选择“全部路锥”或“单设备”；单设备模式会打开设备选择流程并只调整当前设备。")
add_bullet(doc, "警示模式：支持常规施工、夜间增强、雨雾警示、事故应急、静音警示五种模式，模式选择后同步页面当前模式显示。")
add_bullet(doc, "灯光控制：提供 LED 开关、亮度滑杆、慢/中/快三档闪烁频率和爆闪灯开关。")
add_bullet(doc, "声音控制：提供声音开关、音量滑杆、警笛声/蜂鸣声/语音提示/短促警报选择和夜间降噪开关。")
add_bullet(doc, "单设备精调：针对选中设备控制本机 LED、本机亮度、本机频率、本机声音，并提供定位校正入口。")
add_bullet(doc, "单设备地图：在单设备模式下显示设备位置示意图，高亮当前选中的路锥。")
add_bullet(doc, "设备选择器：支持按全部、正常、异常、低电量、位置偏移、倾倒、离线筛选设备，并展示设备健康、电量、信号、分组区域。")
add_bullet(doc, "BLE 状态同步：进入页面时，如果真实 BLE 已连接，会发送 GET_STATE 并根据 STATE 回包更新 LED、声音和语音间隔对应的 UI 状态。")
add_bullet(doc, "控制指令下发：根据 UI 状态生成 RELAY_ON/OFF、VOICE_PLAY、VOICE_REPEAT_ON/OFF、VOICE_INTERVAL 等指令；已连接 BLE 时写入设备，未连接时保留设置并提示。")
add_bullet(doc, "执行反馈：控制页显示发送结果摘要，可区分全线指令、单设备指令、BLE 同步失败、未连接 BLE 等状态。")

add_heading(doc, "六、设备管理中心功能", 1)
add_bullet(doc, "设备看板：展示总设备、在线、异常、离线统计；页面底部固定展示正常、异常、故障、离线数量。")
add_bullet(doc, "搜索：支持按设备编号、区域名称、分组区域关键词筛选。")
add_bullet(doc, "状态筛选：支持全部、正常、异常、故障、离线。倾倒异常归为故障，低电量和位置偏移归为异常。")
add_bullet(doc, "区域筛选：支持全部区域、A组、B组、C组。")
add_bullet(doc, "排序：支持默认排序、电量低优先、电量高优先、在线优先、离线优先。")
add_bullet(doc, "设备列表：每个设备展示编号、分组区域、状态文字、在线/等待重连、电量、信号强度和状态颜色。")
add_bullet(doc, "展开详情：点击设备卡片可展开连接方式、定位状态、蓝牙状态、最近同步时间，并可进入单设备控制。")
add_bullet(doc, "链路诊断：调用 runNearbyDiagnosis，返回附近设备数、蓝牙、网络、定位、云端状态和链路健康摘要。")
add_bullet(doc, "添加蓝牙路锥：设备页内置蓝牙扫描底部面板，包含开启蓝牙、扫描设备、绑定编号、加入分组四步流程。")
add_bullet(doc, "绑定复用：设备页蓝牙扫描和绑定复用 deviceData.scanBluetoothDevices 与 bindBluetoothDevice，绑定后刷新设备列表。")

add_heading(doc, "七、数据与通信能力", 1)
add_table(
    doc,
    ["能力", "当前实现"],
    [
        ["全局状态", "globalData 保存 selectedDeviceId、controlScope、warningMode、deviceGpsData、bleConnected。"],
        ["本地存储", "warningMode 与 lastBoundDevice 写入 wx storage，用于跨页面保留模式和最近绑定设备。"],
        ["mock 数据", "mock.js 提供任务信息、20 个路锥、统计、告警和底部导航。"],
        ["真实 BLE 配置", "服务 UUID 为 000000FF-0000-1000-8000-00805F9B34FB，特征 UUID 为 0000FF01-0000-1000-8000-00805F9B34FB。"],
        ["BLE 发现", "打开蓝牙适配器，按服务 UUID 扫描，并过滤设备名 ESP_GPS_BLE / ESP_GPS。"],
        ["BLE 连接", "创建连接、发现服务和特征、启用 notify、发送 GET_STATE，收到 STATE 后视为绑定成功。"],
        ["消息解析", "支持 JSON GPS、ACK、STATE、ERR 和 UNKNOWN；GPS JSON 会写入 deviceGpsData。"],
        ["控制命令", "根据灯光、声音、频率生成 RELAY_ON/OFF、VOICE_PLAY、VOICE_REPEAT_ON/OFF、VOICE_INTERVAL 或 GET_STATE。"],
        ["公网设备", "5G/4G GPS/NB-IoT 扫描和绑定当前为模拟数据，保留 IMEI 与公网在线状态展示。"],
    ],
    widths=[3.5, 12.5],
)

add_heading(doc, "八、当前实现状态与注意点", 1)
add_bullet(doc, "小程序正式注册页面为首页、连接、控制、设备四页；logs 页面存在但未进入 app.json pages 列表。")
add_bullet(doc, "真实 BLE 通路已写入工具层，控制页和连接页会调用真实 wx BLE API；但没有硬件时页面会依赖 mock 或提示扫描/绑定失败。")
add_bullet(doc, "首页和设备管理页的大部分设备状态仍以 mock 数据为基础，真实 GPS 数据主要通过 deviceGpsData 覆盖首页展示。")
add_bullet(doc, "控制页中亮度、音量、爆闪灯、警示音类型、夜间降噪等 UI 状态目前未全部映射到 BLE 文本协议，已实际映射的是继电器、语音播放/循环和语音间隔。")
add_bullet(doc, "5G/4G GPS 网络通道目前是模拟扫描与绑定，后续需要接入云端或公网设备管理接口。")
add_bullet(doc, "docs/integration.md 已定义当前 BLE 文本协议，可作为 ESP32 固件与小程序联调依据。")

add_heading(doc, "九、功能清单摘要", 1)
add_table(
    doc,
    ["类别", "已覆盖功能"],
    [
        ["态势监控", "任务概览、在线统计、告警统计、地图点位、地图图层、设备高亮、刷新定位"],
        ["告警处置", "低电量、倾倒、位置偏移告警查看；静音、标记处理、定位校正、加强警示等操作入口"],
        ["设备绑定", "BLE 扫描绑定、5G/4G GPS 模拟绑定、绑定结果本地保存、绑定后状态反馈"],
        ["设备管理", "设备列表、搜索、状态筛选、区域筛选、排序、详情展开、链路诊断"],
        ["控制能力", "全线/单设备范围、警示模式、灯光、声音、频率、BLE 指令下发、状态同步"],
        ["通信协议", "BLE 服务/特征发现、notify、GET_STATE、ACK/STATE/ERR 解析、JSON GPS 兼容"],
    ],
    widths=[3.5, 12.5],
)

doc.add_section(WD_SECTION.NEW_PAGE)
add_heading(doc, "附录：主要代码来源", 1)
for path in [
    "apps/wechat-miniprogram/app.json",
    "apps/wechat-miniprogram/app.js",
    "apps/wechat-miniprogram/pages/index/index.js / index.wxml",
    "apps/wechat-miniprogram/pages/connect/connect.js / connect.wxml",
    "apps/wechat-miniprogram/pages/control/control.js / control.wxml",
    "apps/wechat-miniprogram/pages/devices/devices.js / devices.wxml",
    "apps/wechat-miniprogram/utils/mock.js",
    "apps/wechat-miniprogram/utils/device-data.js",
    "docs/integration.md",
]:
    add_bullet(doc, path)

doc.core_properties.title = "智能路锥控制系统小程序功能总结"
doc.core_properties.subject = "小程序功能总结"
doc.core_properties.author = "Codex"
doc.save(OUT)
print(OUT)
