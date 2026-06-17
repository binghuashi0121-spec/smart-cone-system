/*
 * SPDX-FileCopyrightText: 2021-2024 Espressif Systems (Shanghai) CO LTD
 *
 * SPDX-License-Identifier: Unlicense OR CC0-1.0
 */

/****************************************************************************
*
* This is the demo to test the BLE throughput. It should be used together with throughput_server demo.
*
****************************************************************************/

#include "sdkconfig.h"
#include <stdint.h>
#include <string.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <inttypes.h>
#include "nvs.h"
#include "nvs_flash.h"

#include "esp_bt.h"
#include "esp_gap_ble_api.h"
#include "esp_gattc_api.h"
#include "esp_gatt_defs.h"
#include "esp_bt_main.h"
#include "esp_gatt_common_api.h"
#include "esp_gatts_api.h"
#include "esp_log.h"
#include "driver/uart.h"
#include "driver/gpio.h"
#include "driver/ledc.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "esp_timer.h"
#include <math.h>

#define GATTS_TAG "GATTS_GPS"

///Declare static functions
static void gatts_profile_a_event_handler(esp_gatts_cb_event_t event, esp_gatt_if_t gatts_if, esp_ble_gatts_cb_param_t *param);

#define GATTS_SERVICE_UUID_TEST_A   0x00FF
#define GATTS_GPS_CHAR_UUID         0xFF01
#define GATTS_DESCR_UUID_TEST_A     0x3333
#define GATTS_NUM_HANDLE_TEST_A     4

#define TEST_DEVICE_NAME            "ESP_GPS_BLE"
#define TEST_FW_VERSION             "1.0.0"
#define DEFAULT_BATTERY_PERCENT     85

// Chassis motor GPIO/PWM pins are disabled by default because the actual board
// wiring is not defined in this repository. Set CHASSIS_MOTOR_ENABLE to 1 and
// fill the pin macros below when connecting a real mecanum chassis driver.
#define CHASSIS_MOTOR_ENABLE        0
#define CHASSIS_PWM_FREQ_HZ         1000
#define CHASSIS_PWM_RESOLUTION      LEDC_TIMER_10_BIT
#define CHASSIS_PWM_MAX_DUTY        1023

#define CHASSIS_LF_IN1_PIN          (-1)
#define CHASSIS_LF_IN2_PIN          (-1)
#define CHASSIS_LF_PWM_PIN          (-1)
#define CHASSIS_RF_IN1_PIN          (-1)
#define CHASSIS_RF_IN2_PIN          (-1)
#define CHASSIS_RF_PWM_PIN          (-1)
#define CHASSIS_LR_IN1_PIN          (-1)
#define CHASSIS_LR_IN2_PIN          (-1)
#define CHASSIS_LR_PWM_PIN          (-1)
#define CHASSIS_RR_IN1_PIN          (-1)
#define CHASSIS_RR_IN2_PIN          (-1)
#define CHASSIS_RR_PWM_PIN          (-1)
#define TEST_MANUFACTURER_DATA_LEN  17

#define GATTS_DEMO_CHAR_VAL_LEN_MAX 0x40

#define PREPARE_BUF_MAX_SIZE 1024

static uint8_t char1_str[] = {0x11, 0x22, 0x33};
static esp_gatt_char_prop_t a_property = 0;
static uint16_t gps_char_handle = 0;
static uint16_t gps_descr_handle = 0;
static uint16_t adding_char_uuid = 0;

static esp_attr_value_t gatts_demo_char1_val =
{
    .attr_max_len = GATTS_DEMO_CHAR_VAL_LEN_MAX,
    .attr_len     = sizeof(char1_str),
    .attr_value   = char1_str,
};

static uint8_t adv_config_done = 0;
#define adv_config_flag      (1 << 0)
#define scan_rsp_config_flag (1 << 1)

#ifdef CONFIG_SET_RAW_ADV_DATA
static uint8_t raw_adv_data[] = {
        0x02, 0x01, 0x06,
        0x02, 0x0a, 0xeb, 0x03, 0x03, 0xab, 0xcd
};
static uint8_t raw_scan_rsp_data[] = {
        0x0f, 0x09, 0x45, 0x53, 0x50, 0x5f, 0x47, 0x41, 0x54, 0x54, 0x53, 0x5f, 0x44,
        0x45, 0x4d, 0x4f
};
#else

static uint8_t adv_service_uuid128[32] = {
    /* LSB <--------------------------------------------------------------------------------> MSB */
    0xfb, 0x34, 0x9b, 0x5f, 0x80, 0x00, 0x00, 0x80, 0x00, 0x10, 0x00, 0x00, 0xff, 0x00, 0x00, 0x00,
};

// The length of adv data must be less than 31 bytes
//static uint8_t test_manufacturer[TEST_MANUFACTURER_DATA_LEN] =  {0x12, 0x23, 0x45, 0x56};
static esp_ble_adv_data_t adv_data = {
    .set_scan_rsp = false,
    .include_name = false,
    .include_txpower = false,
    .min_interval = 0x0006, //slave connection min interval, Time = min_interval * 1.25 msec
    .max_interval = 0x0010, //slave connection max interval, Time = max_interval * 1.25 msec
    .appearance = 0x00,
    .manufacturer_len = 0, //TEST_MANUFACTURER_DATA_LEN,
    .p_manufacturer_data =  NULL, //&test_manufacturer[0],
    .service_data_len = 0,
    .p_service_data = NULL,
    .service_uuid_len = 16,
    .p_service_uuid = adv_service_uuid128,
    .flag = (ESP_BLE_ADV_FLAG_GEN_DISC | ESP_BLE_ADV_FLAG_BREDR_NOT_SPT),
};
// scan response data
static esp_ble_adv_data_t scan_rsp_data = {
    .set_scan_rsp = true,
    .include_name = true,
    .include_txpower = true,
    //.min_interval = 0x0006,
    //.max_interval = 0x0010,
    .appearance = 0x00,
    .manufacturer_len = 0, //TEST_MANUFACTURER_DATA_LEN,
    .p_manufacturer_data =  NULL, //&test_manufacturer[0],
    .service_data_len = 0,
    .p_service_data = NULL,
    .service_uuid_len = 0,
    .p_service_uuid = NULL,
    .flag = (ESP_BLE_ADV_FLAG_GEN_DISC | ESP_BLE_ADV_FLAG_BREDR_NOT_SPT),
};

#endif /* CONFIG_SET_RAW_ADV_DATA */

static esp_ble_adv_params_t adv_params = {
    .adv_int_min        = 0x20,
    .adv_int_max        = 0x40,
    .adv_type           = ADV_TYPE_IND,
    .own_addr_type      = BLE_ADDR_TYPE_PUBLIC,
    //.peer_addr            =
    //.peer_addr_type       =
    .channel_map        = ADV_CHNL_ALL,
    .adv_filter_policy = ADV_FILTER_ALLOW_SCAN_ANY_CON_ANY,
};

#define PROFILE_NUM 1
#define PROFILE_A_APP_ID 0

struct gatts_profile_inst {
    esp_gatts_cb_t gatts_cb;
    uint16_t gatts_if;
    uint16_t app_id;
    uint16_t conn_id;
    uint16_t service_handle;
    esp_gatt_srvc_id_t service_id;
    uint16_t char_handle;
    esp_bt_uuid_t char_uuid;
    uint16_t descr_handle;
    esp_bt_uuid_t descr_uuid;
};

/* One gatt-based profile one app_id and one gatts_if, this array will store the gatts_if returned by ESP_GATTS_REG_EVT */
static struct gatts_profile_inst gl_profile_tab[PROFILE_NUM] = {
    [PROFILE_A_APP_ID] = {
        .gatts_cb = gatts_profile_a_event_handler,
        .gatts_if = ESP_GATT_IF_NONE,       /* Not get the gatt_if, so initial is ESP_GATT_IF_NONE */
    },
};

typedef struct {
    uint8_t                 *prepare_buf;
    int                     prepare_len;
} prepare_type_env_t;

static prepare_type_env_t a_prepare_write_env;

void example_write_event_env(esp_gatt_if_t gatts_if, prepare_type_env_t *prepare_write_env, esp_ble_gatts_cb_param_t *param);
void example_exec_write_event_env(prepare_type_env_t *prepare_write_env, esp_ble_gatts_cb_param_t *param);

static int read_battery_percent(void)
{
    return DEFAULT_BATTERY_PERCENT;
}

static bool relay_on = false;
static bool voice_repeat_on = false;
static int voice_interval_ms = 3000;
static char chassis_motion[16] = "STOP";
static char chassis_speed[8] = "LOW";

#if CHASSIS_MOTOR_ENABLE
static bool chassis_motor_ready = false;

typedef struct {
    int in1_pin;
    int in2_pin;
    int pwm_pin;
    ledc_channel_t channel;
} chassis_wheel_t;

static const chassis_wheel_t chassis_wheels[4] = {
    { CHASSIS_LF_IN1_PIN, CHASSIS_LF_IN2_PIN, CHASSIS_LF_PWM_PIN, LEDC_CHANNEL_0 },
    { CHASSIS_RF_IN1_PIN, CHASSIS_RF_IN2_PIN, CHASSIS_RF_PWM_PIN, LEDC_CHANNEL_1 },
    { CHASSIS_LR_IN1_PIN, CHASSIS_LR_IN2_PIN, CHASSIS_LR_PWM_PIN, LEDC_CHANNEL_2 },
    { CHASSIS_RR_IN1_PIN, CHASSIS_RR_IN2_PIN, CHASSIS_RR_PWM_PIN, LEDC_CHANNEL_3 },
};
#endif

static bool chassis_is_valid_motion(const char *motion)
{
    return motion &&
           (strcmp(motion, "FORWARD") == 0 ||
            strcmp(motion, "BACKWARD") == 0 ||
            strcmp(motion, "LEFT") == 0 ||
            strcmp(motion, "RIGHT") == 0 ||
            strcmp(motion, "TURN_LEFT") == 0 ||
            strcmp(motion, "TURN_RIGHT") == 0);
}

static bool chassis_is_valid_speed(const char *speed)
{
    return speed &&
           (strcmp(speed, "LOW") == 0 ||
            strcmp(speed, "MEDIUM") == 0 ||
            strcmp(speed, "HIGH") == 0);
}

static int chassis_speed_to_duty_percent(const char *speed)
{
    if (strcmp(speed, "HIGH") == 0) {
        return 85;
    }
    if (strcmp(speed, "MEDIUM") == 0) {
        return 60;
    }
    return 35;
}

static void chassis_motor_init(void)
{
#if CHASSIS_MOTOR_ENABLE
    ledc_timer_config_t timer_config = {
        .speed_mode = LEDC_LOW_SPEED_MODE,
        .duty_resolution = CHASSIS_PWM_RESOLUTION,
        .timer_num = LEDC_TIMER_0,
        .freq_hz = CHASSIS_PWM_FREQ_HZ,
        .clk_cfg = LEDC_AUTO_CLK,
    };
    ESP_ERROR_CHECK(ledc_timer_config(&timer_config));

    for (int i = 0; i < 4; i++) {
        const chassis_wheel_t *wheel = &chassis_wheels[i];
        if (wheel->in1_pin < 0 || wheel->in2_pin < 0 || wheel->pwm_pin < 0) {
            ESP_LOGE(GATTS_TAG, "Chassis motor pins are not configured; keep CHASSIS_MOTOR_ENABLE=0 or fill all pin macros");
            return;
        }
        gpio_config_t io_conf = {
            .pin_bit_mask = (1ULL << wheel->in1_pin) | (1ULL << wheel->in2_pin),
            .mode = GPIO_MODE_OUTPUT,
            .pull_up_en = GPIO_PULLUP_DISABLE,
            .pull_down_en = GPIO_PULLDOWN_DISABLE,
            .intr_type = GPIO_INTR_DISABLE,
        };
        ESP_ERROR_CHECK(gpio_config(&io_conf));

        ledc_channel_config_t channel_config = {
            .gpio_num = wheel->pwm_pin,
            .speed_mode = LEDC_LOW_SPEED_MODE,
            .channel = wheel->channel,
            .intr_type = LEDC_INTR_DISABLE,
            .timer_sel = LEDC_TIMER_0,
            .duty = 0,
            .hpoint = 0,
        };
        ESP_ERROR_CHECK(ledc_channel_config(&channel_config));
    }
    chassis_motor_ready = true;
#else
    ESP_LOGW(GATTS_TAG, "Chassis motor GPIO/PWM output is disabled; BLE commands update protocol state only");
#endif
}

static void chassis_set_wheel(int wheel_index, int direction, int duty_percent)
{
#if CHASSIS_MOTOR_ENABLE
    if (!chassis_motor_ready || wheel_index < 0 || wheel_index >= 4) {
        return;
    }
    const chassis_wheel_t *wheel = &chassis_wheels[wheel_index];
    uint32_t duty = direction == 0 ? 0 : (CHASSIS_PWM_MAX_DUTY * duty_percent / 100);
    gpio_set_level(wheel->in1_pin, direction > 0 ? 1 : 0);
    gpio_set_level(wheel->in2_pin, direction < 0 ? 1 : 0);
    ledc_set_duty(LEDC_LOW_SPEED_MODE, wheel->channel, duty);
    ledc_update_duty(LEDC_LOW_SPEED_MODE, wheel->channel);
#else
    (void)wheel_index;
    (void)direction;
    (void)duty_percent;
#endif
}

static void chassis_apply_wheels(int lf, int rf, int lr, int rr, int duty_percent)
{
    chassis_set_wheel(0, lf, duty_percent);
    chassis_set_wheel(1, rf, duty_percent);
    chassis_set_wheel(2, lr, duty_percent);
    chassis_set_wheel(3, rr, duty_percent);
}

static void chassis_stop(void)
{
    strncpy(chassis_motion, "STOP", sizeof(chassis_motion) - 1);
    chassis_motion[sizeof(chassis_motion) - 1] = 0;
    chassis_apply_wheels(0, 0, 0, 0, 0);
}

static bool chassis_apply_motion(const char *motion, const char *speed)
{
    if (!chassis_is_valid_motion(motion) || !chassis_is_valid_speed(speed)) {
        return false;
    }

    strncpy(chassis_motion, motion, sizeof(chassis_motion) - 1);
    chassis_motion[sizeof(chassis_motion) - 1] = 0;
    strncpy(chassis_speed, speed, sizeof(chassis_speed) - 1);
    chassis_speed[sizeof(chassis_speed) - 1] = 0;

    const int duty_percent = chassis_speed_to_duty_percent(speed);
    if (strcmp(motion, "FORWARD") == 0) {
        chassis_apply_wheels(1, 1, 1, 1, duty_percent);
    } else if (strcmp(motion, "BACKWARD") == 0) {
        chassis_apply_wheels(-1, -1, -1, -1, duty_percent);
    } else if (strcmp(motion, "LEFT") == 0) {
        chassis_apply_wheels(-1, 1, 1, -1, duty_percent);
    } else if (strcmp(motion, "RIGHT") == 0) {
        chassis_apply_wheels(1, -1, -1, 1, duty_percent);
    } else if (strcmp(motion, "TURN_LEFT") == 0) {
        chassis_apply_wheels(-1, 1, -1, 1, duty_percent);
    } else if (strcmp(motion, "TURN_RIGHT") == 0) {
        chassis_apply_wheels(1, -1, 1, -1, duty_percent);
    }
    return true;
}

static void send_protocol_notify(const char *message)
{
    if (!message || gps_char_handle == 0 || gl_profile_tab[PROFILE_A_APP_ID].conn_id == 0xffff) {
        return;
    }
    esp_ble_gatts_send_indicate(gl_profile_tab[PROFILE_A_APP_ID].gatts_if,
                                gl_profile_tab[PROFILE_A_APP_ID].conn_id,
                                gps_char_handle,
                                strlen(message),
                                (uint8_t *)message,
                                false);
}

static void build_state_message(char *buffer, size_t buffer_len)
{
    snprintf(buffer, buffer_len, "STATE|RELAY=%s|VOICE_REPEAT=%s|VOICE_INTERVAL=%d|CHASSIS=%s|CHASSIS_SPEED=%s",
             relay_on ? "ON" : "OFF",
             voice_repeat_on ? "ON" : "OFF",
             voice_interval_ms,
             chassis_motion,
             chassis_speed);
}

static void send_state_notify(void)
{
    char state[160];
    build_state_message(state, sizeof(state));
    send_protocol_notify(state);
}

static void handle_protocol_command(char *command)
{
    if (!command) {
        send_protocol_notify("ERR|UNKNOWN_CMD");
        return;
    }
    command[strcspn(command, "\r\n")] = 0;
    ESP_LOGI(GATTS_TAG, "Protocol command: %s", command);

    if (strcmp(command, "PING") == 0) {
        send_protocol_notify("ACK|CONNECTED|OK");
    } else if (strcmp(command, "GET_STATE") == 0) {
        send_state_notify();
    } else if (strcmp(command, "RELAY_ON") == 0) {
        relay_on = true;
        send_protocol_notify("ACK|RELAY_ON|OK");
        send_state_notify();
    } else if (strcmp(command, "RELAY_OFF") == 0) {
        relay_on = false;
        send_protocol_notify("ACK|RELAY_OFF|OK");
        send_state_notify();
    } else if (strcmp(command, "VOICE_PLAY") == 0) {
        send_protocol_notify("ACK|VOICE_PLAY|OK");
    } else if (strcmp(command, "VOICE_REPEAT_ON") == 0) {
        voice_repeat_on = true;
        send_protocol_notify("ACK|VOICE_REPEAT_ON|OK");
        send_state_notify();
    } else if (strcmp(command, "VOICE_REPEAT_OFF") == 0) {
        voice_repeat_on = false;
        send_protocol_notify("ACK|VOICE_REPEAT_OFF|OK");
        send_state_notify();
    } else if (strncmp(command, "VOICE_INTERVAL=", 15) == 0) {
        int interval = atoi(command + 15);
        if (interval < 500) {
            send_protocol_notify("ERR|VOICE_INTERVAL|MIN_500");
            return;
        }
        voice_interval_ms = interval;
        send_protocol_notify("ACK|VOICE_INTERVAL|OK");
        send_state_notify();
    } else if (strncmp(command, "CHASSIS_MOVE=", 13) == 0) {
        char *motion = command + 13;
        char *speed = strchr(motion, ',');
        if (!speed) {
            send_protocol_notify("ERR|CHASSIS_MOVE|INVALID_PARAM");
            return;
        }
        *speed = 0;
        speed += 1;
        if (!chassis_apply_motion(motion, speed)) {
            send_protocol_notify("ERR|CHASSIS_MOVE|INVALID_PARAM");
            return;
        }
        send_protocol_notify("ACK|CHASSIS_MOVE|OK");
        send_state_notify();
    } else if (strcmp(command, "CHASSIS_STOP") == 0) {
        chassis_stop();
        send_protocol_notify("ACK|CHASSIS_STOP|OK");
        send_state_notify();
    } else {
        send_protocol_notify("ERR|UNKNOWN_CMD");
    }
}

static esp_err_t add_profile_char(uint16_t uuid16, esp_gatt_char_prop_t property, esp_gatt_perm_t perm)
{
    esp_bt_uuid_t char_uuid = {
        .len = ESP_UUID_LEN_16,
        .uuid.uuid16 = uuid16,
    };
    adding_char_uuid = uuid16;
    return esp_ble_gatts_add_char(gl_profile_tab[PROFILE_A_APP_ID].service_handle, &char_uuid,
                                  perm, property, &gatts_demo_char1_val, NULL);
}

// GPS UART Config
#define GPS_UART_NUM          UART_NUM_1
#define GPS_TXD_PIN           (GPIO_NUM_17)
#define GPS_RXD_PIN           (GPIO_NUM_18)
#define GPS_BAUD_RATE         115200
#define BUF_SIZE              (1024)

static void gps_uart_init(void) {
    ESP_LOGI(GATTS_TAG, "Initializing GPS UART%d: Baudrate:%d, TX:%d, RX:%d", GPS_UART_NUM, GPS_BAUD_RATE, GPS_TXD_PIN, GPS_RXD_PIN);
    const uart_config_t uart_config = {
        .baud_rate = GPS_BAUD_RATE,
        .data_bits = UART_DATA_8_BITS,
        .parity = UART_PARITY_DISABLE,
        .stop_bits = UART_STOP_BITS_1,
        .flow_ctrl = UART_HW_FLOWCTRL_DISABLE,
        .source_clk = UART_SCLK_DEFAULT,
    };
    uart_driver_install(GPS_UART_NUM, BUF_SIZE * 2, 0, 0, NULL, 0);
    uart_param_config(GPS_UART_NUM, &uart_config);
    uart_set_pin(GPS_UART_NUM, GPS_TXD_PIN, GPS_RXD_PIN, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE);
}

// GPS Data parsing
typedef struct {
    float latitude;
    float longitude;
    char status;
} gps_data_t;

static float convert_to_decimal_degrees(const char* nmea_data, char direction) {
    if (strlen(nmea_data) < 4) return 0.0;
    
    float raw_value = atof(nmea_data);
    int degrees = (int)(raw_value / 100);
    float minutes = raw_value - (degrees * 100);
    float decimal_degrees = degrees + (minutes / 60.0);
    
    if (direction == 'S' || direction == 'W') {
        decimal_degrees *= -1;
    }
    return decimal_degrees;
}

static void parse_rmc(char* line, gps_data_t* gps_data) {
    // $GNRMC,090445.00,A,2240.62039,N,11359.86704,E,0.008,,130923,,,D,V*17
    char* token;
    int count = 0;
    char* temp_line = strdup(line);
    char* p = temp_line;

    while ((token = strsep(&p, ",")) != NULL) {
        if (count == 2) { // status
            gps_data->status = token[0];
        } else if (count == 3) { // lat
            gps_data->latitude = convert_to_decimal_degrees(token, 'N'); // temporary
        } else if (count == 4) { // lat dir
            if (token[0] == 'S') gps_data->latitude *= -1;
        } else if (count == 5) { // lon
            gps_data->longitude = convert_to_decimal_degrees(token, 'E'); // temporary
        } else if (count == 6) { // lon dir
            if (token[0] == 'W') gps_data->longitude *= -1;
        }
        count++;
    }
    free(temp_line);
}

static void gps_task(void *pvParameters) {
    uint8_t* data = (uint8_t*) malloc(BUF_SIZE);
    gps_data_t gps_info;
    ESP_LOGI(GATTS_TAG, "GPS task started, waiting for data...");
    while (1) {
        int len = uart_read_bytes(GPS_UART_NUM, data, BUF_SIZE - 1, 100 / portTICK_PERIOD_MS);
        if (len > 0) {
            data[len] = 0;
            // ESP_LOGD(GATTS_TAG, "Raw GPS data: %s", (char*)data); // Debug level for raw data
            char* line = strtok((char*)data, "\n");
            while (line != NULL) {
                if (strstr(line, "$GPRMC") || strstr(line, "$GNRMC")) {
                    ESP_LOGI(GATTS_TAG, "Received RMC sentence: %s", line);
                    parse_rmc(line, &gps_info);
                    if (gps_info.status == 'A') {
                        ESP_LOGI(GATTS_TAG, "GPS Fixed! Lat: %.6f, Lon: %.6f", gps_info.latitude, gps_info.longitude);
                        
                        // Send to BLE
                        if (gl_profile_tab[PROFILE_A_APP_ID].conn_id != 0xffff && gps_char_handle != 0) {
                            char ble_data[96];
                            snprintf(ble_data, sizeof(ble_data), "{\"lat\":%.6f,\"lon\":%.6f,\"fix\":\"%c\",\"bat\":%d}",
                                     gps_info.latitude, gps_info.longitude, gps_info.status, read_battery_percent());
                            ESP_LOGI(GATTS_TAG, "Sending GPS data to BLE: %s", ble_data);
                            esp_ble_gatts_send_indicate(gl_profile_tab[PROFILE_A_APP_ID].gatts_if, 
                                                       gl_profile_tab[PROFILE_A_APP_ID].conn_id,
                                                       gps_char_handle,
                                                       strlen(ble_data), (uint8_t*)ble_data, false);
                        } else {
                            ESP_LOGW(GATTS_TAG, "GPS Fixed but BLE not connected, data not sent");
                        }
                    } else {
                        ESP_LOGW(GATTS_TAG, "GPS data received but no valid fix (Status: %c)", gps_info.status);
                    }
                }
                line = strtok(NULL, "\n");
            }
        }
    }
    free(data);
}

static void esp_gap_cb(esp_gap_ble_cb_event_t event, esp_ble_gap_cb_param_t *param)
{
    switch (event) {
    case ESP_GAP_BLE_ADV_DATA_SET_COMPLETE_EVT:
        adv_config_done &= (~adv_config_flag);
        if (adv_config_done == 0){
            esp_ble_gap_start_advertising(&adv_params);
        }
        break;
    case ESP_GAP_BLE_SCAN_RSP_DATA_SET_COMPLETE_EVT:
        adv_config_done &= (~scan_rsp_config_flag);
        if (adv_config_done == 0){
            esp_ble_gap_start_advertising(&adv_params);
        }
        break;
    case ESP_GAP_BLE_ADV_START_COMPLETE_EVT:
        //advertising start complete event to indicate advertising start successfully or failed
        if (param->adv_start_cmpl.status != ESP_BT_STATUS_SUCCESS) {
            ESP_LOGE(GATTS_TAG, "Advertising start failed");
        }
        break;
    case ESP_GAP_BLE_ADV_STOP_COMPLETE_EVT:
        if (param->adv_stop_cmpl.status != ESP_BT_STATUS_SUCCESS) {
            ESP_LOGE(GATTS_TAG, "Advertising stop failed");
        } else {
            ESP_LOGI(GATTS_TAG, "Stop advertising successfully");
        }
        break;
    case ESP_GAP_BLE_UPDATE_CONN_PARAMS_EVT:
         ESP_LOGI(GATTS_TAG, "update connection parameters status = %d, min_int = %d, max_int = %d,conn_int = %d,latency = %d, timeout = %d",
                  param->update_conn_params.status,
                  param->update_conn_params.min_int,
                  param->update_conn_params.max_int,
                  param->update_conn_params.conn_int,
                  param->update_conn_params.latency,
                  param->update_conn_params.timeout);
        break;
    default:
        break;
    }
}

void example_write_event_env(esp_gatt_if_t gatts_if, prepare_type_env_t *prepare_write_env, esp_ble_gatts_cb_param_t *param){
    esp_gatt_status_t status = ESP_GATT_OK;
    if (param->write.need_rsp){
        if (param->write.is_prep){
            if (prepare_write_env->prepare_buf == NULL) {
                prepare_write_env->prepare_buf = (uint8_t *)malloc(PREPARE_BUF_MAX_SIZE*sizeof(uint8_t));
                prepare_write_env->prepare_len = 0;
                if (prepare_write_env->prepare_buf == NULL) {
                    ESP_LOGE(GATTS_TAG, "Gatt_server prep no mem");
                    status = ESP_GATT_NO_RESOURCES;
                }
            } else {
                if(param->write.offset > PREPARE_BUF_MAX_SIZE) {
                    status = ESP_GATT_INVALID_OFFSET;
                } else if ((param->write.offset + param->write.len) > PREPARE_BUF_MAX_SIZE) {
                    status = ESP_GATT_INVALID_ATTR_LEN;
                }
            }

            esp_gatt_rsp_t *gatt_rsp = (esp_gatt_rsp_t *)malloc(sizeof(esp_gatt_rsp_t));
            gatt_rsp->attr_value.len = param->write.len;
            gatt_rsp->attr_value.handle = param->write.handle;
            gatt_rsp->attr_value.offset = param->write.offset;
            gatt_rsp->attr_value.auth_req = ESP_GATT_AUTH_REQ_NONE;
            memcpy(gatt_rsp->attr_value.value, param->write.value, param->write.len);
            esp_err_t response_err = esp_ble_gatts_send_response(gatts_if, param->write.conn_id, param->write.trans_id, status, gatt_rsp);
            if (response_err != ESP_OK){
               ESP_LOGE(GATTS_TAG, "Send response error");
            }
            free(gatt_rsp);
            if (status != ESP_GATT_OK){
                return;
            }
            memcpy(prepare_write_env->prepare_buf + param->write.offset,
                   param->write.value,
                   param->write.len);
            prepare_write_env->prepare_len += param->write.len;

        }else{
            esp_ble_gatts_send_response(gatts_if, param->write.conn_id, param->write.trans_id, status, NULL);
        }
    }
}

void example_exec_write_event_env(prepare_type_env_t *prepare_write_env, esp_ble_gatts_cb_param_t *param){
    if (param->exec_write.exec_write_flag == ESP_GATT_PREP_WRITE_EXEC){
        ESP_LOG_BUFFER_HEX(GATTS_TAG, prepare_write_env->prepare_buf, prepare_write_env->prepare_len);
    }else{
        ESP_LOGI(GATTS_TAG,"ESP_GATT_PREP_WRITE_CANCEL");
    }
    if (prepare_write_env->prepare_buf) {
        free(prepare_write_env->prepare_buf);
        prepare_write_env->prepare_buf = NULL;
    }
    prepare_write_env->prepare_len = 0;
}

static void gatts_profile_a_event_handler(esp_gatts_cb_event_t event, esp_gatt_if_t gatts_if, esp_ble_gatts_cb_param_t *param) {
    switch (event) {
    case ESP_GATTS_REG_EVT:
        ESP_LOGI(GATTS_TAG, "REGISTER_APP_EVT, status %d, app_id %d", param->reg.status, param->reg.app_id);
        gl_profile_tab[PROFILE_A_APP_ID].service_id.is_primary = true;
        gl_profile_tab[PROFILE_A_APP_ID].service_id.id.inst_id = 0x00;
        gl_profile_tab[PROFILE_A_APP_ID].service_id.id.uuid.len = ESP_UUID_LEN_16;
        gl_profile_tab[PROFILE_A_APP_ID].service_id.id.uuid.uuid.uuid16 = GATTS_SERVICE_UUID_TEST_A;

        esp_ble_gap_set_device_name(TEST_DEVICE_NAME);
        esp_ble_gap_config_adv_data(&adv_data);
        adv_config_done |= adv_config_flag;
        esp_ble_gap_config_adv_data(&scan_rsp_data);
        adv_config_done |= scan_rsp_config_flag;

        esp_ble_gatts_create_service(gatts_if, &gl_profile_tab[PROFILE_A_APP_ID].service_id, GATTS_NUM_HANDLE_TEST_A);
        break;
    case ESP_GATTS_READ_EVT: {
        ESP_LOGI(GATTS_TAG, "GATT_READ_EVT, conn_id %d, trans_id %" PRIu32 ", handle %d", param->read.conn_id, param->read.trans_id, param->read.handle);
        esp_gatt_rsp_t rsp;
        memset(&rsp, 0, sizeof(esp_gatt_rsp_t));
        rsp.attr_value.handle = param->read.handle;
        if (param->read.handle == gps_char_handle) {
            char state[160];
            build_state_message(state, sizeof(state));
            rsp.attr_value.len = strlen(state);
            memcpy(rsp.attr_value.value, state, rsp.attr_value.len);
        }
        esp_ble_gatts_send_response(gatts_if, param->read.conn_id, param->read.trans_id,
                                    ESP_GATT_OK, &rsp);
        break;
    }
    case ESP_GATTS_WRITE_EVT: {
        ESP_LOGI(GATTS_TAG, "GATT_WRITE_EVT, conn_id %d, trans_id %" PRIu32 ", handle %d", param->write.conn_id, param->write.trans_id, param->write.handle);
        if (!param->write.is_prep){
            ESP_LOGI(GATTS_TAG, "GATT_WRITE_EVT, value len %d, value :", param->write.len);
            ESP_LOG_BUFFER_HEX(GATTS_TAG, param->write.value, param->write.len);
            if (param->write.handle == gps_char_handle) {
                char command[128];
                int copy_len = param->write.len < (sizeof(command) - 1) ? param->write.len : (sizeof(command) - 1);
                memcpy(command, param->write.value, copy_len);
                command[copy_len] = 0;
                handle_protocol_command(command);
            }
        }
        example_write_event_env(gatts_if, &a_prepare_write_env, param);
        break;
    }
    case ESP_GATTS_EXEC_WRITE_EVT:
        ESP_LOGI(GATTS_TAG,"ESP_GATTS_EXEC_WRITE_EVT");
        esp_ble_gatts_send_response(gatts_if, param->exec_write.conn_id, param->exec_write.trans_id, ESP_GATT_OK, NULL);
        example_exec_write_event_env(&a_prepare_write_env, param);
        break;
    case ESP_GATTS_MTU_EVT:
        ESP_LOGI(GATTS_TAG, "ESP_GATTS_MTU_EVT, MTU %d", param->mtu.mtu);
        break;
    case ESP_GATTS_UNREG_EVT:
        break;
    case ESP_GATTS_CREATE_EVT:
        ESP_LOGI(GATTS_TAG, "CREATE_SERVICE_EVT, status %d,  service_handle %d", param->create.status, param->create.service_handle);
        gl_profile_tab[PROFILE_A_APP_ID].service_handle = param->create.service_handle;

        esp_ble_gatts_start_service(gl_profile_tab[PROFILE_A_APP_ID].service_handle);
        a_property = ESP_GATT_CHAR_PROP_BIT_READ | ESP_GATT_CHAR_PROP_BIT_WRITE | ESP_GATT_CHAR_PROP_BIT_NOTIFY;
        esp_err_t add_char_ret = add_profile_char(GATTS_GPS_CHAR_UUID, a_property, ESP_GATT_PERM_READ | ESP_GATT_PERM_WRITE);
        if (add_char_ret){
            ESP_LOGE(GATTS_TAG, "add char failed, error code =%x",add_char_ret);
        }
        break;
    case ESP_GATTS_ADD_INCL_SRVC_EVT:
        break;
    case ESP_GATTS_ADD_CHAR_EVT: {
        uint16_t length = 0;
        const uint8_t *prf_char;

        ESP_LOGI(GATTS_TAG, "ADD_CHAR_EVT, status %d,  attr_handle %d, service_handle %d",
                param->add_char.status, param->add_char.attr_handle, param->add_char.service_handle);
        if (adding_char_uuid == GATTS_GPS_CHAR_UUID) {
            gps_char_handle = param->add_char.attr_handle;
            gl_profile_tab[PROFILE_A_APP_ID].char_handle = param->add_char.attr_handle;
        }
        esp_err_t get_attr_ret = esp_ble_gatts_get_attr_value(param->add_char.attr_handle,  &length, &prf_char);
        if (get_attr_ret == ESP_FAIL){
            ESP_LOGE(GATTS_TAG, "ILLEGAL HANDLE");
        }

        if (prf_char) {
            ESP_LOGI(GATTS_TAG, "the value of characteristic is %x", prf_char[0]);
        }
        if (adding_char_uuid == GATTS_GPS_CHAR_UUID) {
            gl_profile_tab[PROFILE_A_APP_ID].descr_uuid.len = ESP_UUID_LEN_16;
            gl_profile_tab[PROFILE_A_APP_ID].descr_uuid.uuid.uuid16 = ESP_GATT_UUID_CHAR_CLIENT_CONFIG;
            esp_err_t add_descr_ret = esp_ble_gatts_add_char_descr(gl_profile_tab[PROFILE_A_APP_ID].service_handle, &gl_profile_tab[PROFILE_A_APP_ID].descr_uuid,
                                                                    ESP_GATT_PERM_READ | ESP_GATT_PERM_WRITE, NULL, NULL);
            if (add_descr_ret){
                ESP_LOGE(GATTS_TAG, "add char descr failed, error code =%x", add_descr_ret);
            }
        }
        break;
    }
    case ESP_GATTS_ADD_CHAR_DESCR_EVT:
        gps_descr_handle = param->add_char_descr.attr_handle;
        gl_profile_tab[PROFILE_A_APP_ID].descr_handle = param->add_char_descr.attr_handle;
        ESP_LOGI(GATTS_TAG, "ADD_DESCR_EVT, status %d, attr_handle %d, service_handle %d",
                 param->add_char_descr.status, param->add_char_descr.attr_handle, param->add_char_descr.service_handle);
        break;
    case ESP_GATTS_DELETE_EVT:
        break;
    case ESP_GATTS_START_EVT:
        ESP_LOGI(GATTS_TAG, "SERVICE_START_EVT, status %d, service_handle %d",
                 param->start.status, param->start.service_handle);
        break;
    case ESP_GATTS_STOP_EVT:
        break;
    case ESP_GATTS_CONNECT_EVT: {
        esp_ble_conn_update_params_t conn_params = {0};
        memcpy(conn_params.bda, param->connect.remote_bda, sizeof(esp_bd_addr_t));
        /* For the IOS system, please reference the apple official documents about the ble connection parameters restrictions. */
        conn_params.latency = 0;
        conn_params.max_int = 0x20;    // max_int = 0x20*1.25ms = 40ms
        conn_params.min_int = 0x10;    // min_int = 0x10*1.25ms = 20ms
        conn_params.timeout = 400;    // timeout = 400*10ms = 4000ms
        ESP_LOGI(GATTS_TAG, "ESP_GATTS_CONNECT_EVT, conn_id %d, remote "ESP_BD_ADDR_STR"", param->connect.conn_id,
                 ESP_BD_ADDR_HEX(param->connect.remote_bda));
        gl_profile_tab[PROFILE_A_APP_ID].conn_id = param->connect.conn_id;
        //start sent the update connection parameters to the peer device.
        esp_ble_gap_update_conn_params(&conn_params);
        break;
    }
    case ESP_GATTS_DISCONNECT_EVT:
        ESP_LOGI(GATTS_TAG, "ESP_GATTS_DISCONNECT_EVT, disconnect reason 0x%x", param->disconnect.reason);
        gl_profile_tab[PROFILE_A_APP_ID].conn_id = 0xffff;
        esp_ble_gap_start_advertising(&adv_params);
        break;
    case ESP_GATTS_CONF_EVT:
        ESP_LOGI(GATTS_TAG, "ESP_GATTS_CONF_EVT, status %d, attr_handle %d", param->conf.status, param->conf.handle);
        if (param->conf.status != ESP_GATT_OK){
            ESP_LOG_BUFFER_HEX(GATTS_TAG, param->conf.value, param->conf.len);
        }
        break;
    case ESP_GATTS_OPEN_EVT:
    case ESP_GATTS_CANCEL_OPEN_EVT:
    case ESP_GATTS_CLOSE_EVT:
    case ESP_GATTS_LISTEN_EVT:
    case ESP_GATTS_CONGEST_EVT:
    default:
        break;
    }
}

static void gatts_event_handler(esp_gatts_cb_event_t event, esp_gatt_if_t gatts_if, esp_ble_gatts_cb_param_t *param)
{
    /* If event is register event, store the gatts_if for each profile */
    if (event == ESP_GATTS_REG_EVT) {
        if (param->reg.status == ESP_GATT_OK) {
            gl_profile_tab[param->reg.app_id].gatts_if = gatts_if;
        } else {
            ESP_LOGI(GATTS_TAG, "Reg app failed, app_id %04x, status %d",
                    param->reg.app_id,
                    param->reg.status);
            return;
        }
    }

    /* If the gatts_if equal to profile A, call profile A cb handler,
     * so here call each profile's callback */
    do {
        int idx;
        for (idx = 0; idx < PROFILE_NUM; idx++) {
            if (gatts_if == ESP_GATT_IF_NONE || /* ESP_GATT_IF_NONE, not specify a certain gatts_if, need to call every profile cb function */
                    gatts_if == gl_profile_tab[idx].gatts_if) {
                if (gl_profile_tab[idx].gatts_cb) {
                    gl_profile_tab[idx].gatts_cb(event, gatts_if, param);
                }
            }
        }
    } while (0);
}

void app_main(void)
{
    esp_err_t ret;

    // Initialize NVS.
    ret = nvs_flash_init();
    if (ret == ESP_ERR_NVS_NO_FREE_PAGES || ret == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        ret = nvs_flash_init();
    }
    ESP_ERROR_CHECK(ret);

    ESP_ERROR_CHECK(esp_bt_controller_mem_release(ESP_BT_MODE_CLASSIC_BT));
    gl_profile_tab[PROFILE_A_APP_ID].conn_id = 0xffff;

    esp_bt_controller_config_t bt_cfg = BT_CONTROLLER_INIT_CONFIG_DEFAULT();
    ret = esp_bt_controller_init(&bt_cfg);
    if (ret) {
        ESP_LOGE(GATTS_TAG, "%s initialize controller failed: %s", __func__, esp_err_to_name(ret));
        return;
    }

    ret = esp_bt_controller_enable(ESP_BT_MODE_BLE);
    if (ret) {
        ESP_LOGE(GATTS_TAG, "%s enable controller failed: %s", __func__, esp_err_to_name(ret));
        return;
    }

    ret = esp_bluedroid_init();
    if (ret) {
        ESP_LOGE(GATTS_TAG, "%s init bluetooth failed: %s", __func__, esp_err_to_name(ret));
        return;
    }

    ret = esp_bluedroid_enable();
    if (ret) {
        ESP_LOGE(GATTS_TAG, "%s enable bluetooth failed: %s", __func__, esp_err_to_name(ret));
        return;
    }

    ret = esp_ble_gatts_register_callback(gatts_event_handler);
    if (ret){
        ESP_LOGE(GATTS_TAG, "gatts register error, error code = %x", ret);
        return;
    }
    ret = esp_ble_gap_register_callback(esp_gap_cb);
    if (ret){
        ESP_LOGE(GATTS_TAG, "gap register error, error code = %x", ret);
        return;
    }
    ret = esp_ble_gatts_app_register(PROFILE_A_APP_ID);
    if (ret){
        ESP_LOGE(GATTS_TAG, "gatts app register error, error code = %x", ret);
        return;
    }
    esp_err_t local_mtu_ret = esp_ble_gatt_set_local_mtu(517);
    if (local_mtu_ret){
        ESP_LOGE(GATTS_TAG, "set local  MTU failed, error code = %x", local_mtu_ret);
    }

    // Initialize optional chassis motor GPIO/PWM output.
    chassis_motor_init();

    // Initialize GPS UART
    gps_uart_init();
    
    // Create GPS Task
    xTaskCreate(gps_task, "gps_task", 4096, NULL, 10, NULL);
}
