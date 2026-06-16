# BLE Integration Protocol

This document defines the current WeChat mini program to ESP32 BLE protocol for
the smart cone binding and control flow.

## Device Information

- Device Name: `ESP_GPS_BLE`
- Service UUID: `0x00FF`
- Characteristic UUID: `0xFF01`
- Characteristic Properties: `read / write / notify`
- Data Encoding: UTF-8 string

The mini program should discover devices named `ESP_GPS_BLE`. During transition
debugging it may also accept names containing `ESP_GPS`.

## Mini Program to ESP Commands

- `PING`
- `GET_STATE`
- `RELAY_ON`
- `RELAY_OFF`
- `VOICE_PLAY`
- `VOICE_REPEAT_ON`
- `VOICE_REPEAT_OFF`
- `VOICE_INTERVAL=<ms>`

`VOICE_INTERVAL` is measured in milliseconds. The minimum accepted value is
`500`.

## ESP to Mini Program Messages

- `ACK|CONNECTED|OK`
- `ACK|RELAY_ON|OK`
- `ACK|RELAY_OFF|OK`
- `ACK|VOICE_PLAY|OK`
- `ACK|VOICE_REPEAT_ON|OK`
- `ACK|VOICE_REPEAT_OFF|OK`
- `ACK|VOICE_INTERVAL|OK`
- `STATE|RELAY=ON|VOICE_REPEAT=OFF|VOICE_INTERVAL=3000`
- `ERR|UNKNOWN_CMD`
- `ERR|VOICE_INTERVAL|MIN_500`

`STATE` is the source of truth for the control page. The mini program should
update local UI state from `STATE` after binding and after control changes.

## Binding Flow

1. Open the Bluetooth adapter and scan for `ESP_GPS_BLE`.
2. Create the BLE connection.
3. Discover service `0x00FF` and characteristic `0xFF01`.
4. Enable notify on `0xFF01`.
5. Send `GET_STATE`.
6. Treat the device as bound only after a valid `STATE|...` message is received.
7. Store the bound device locally and use later control buttons to send the text
   commands above.

No separate `BIND` command is used in this version.

## Error Handling

- Unknown commands return `ERR|UNKNOWN_CMD`.
- `VOICE_INTERVAL` values below `500` return `ERR|VOICE_INTERVAL|MIN_500`.
- The mini program should show the error and keep the previous known `STATE`
  until a new valid state message arrives.

## Compatibility

The ESP firmware may still notify JSON GPS payloads such as:

```json
{"lat":22.676000,"lon":113.997780,"fix":"A","bat":85}
```

The mini program keeps this JSON parser for GPS data while routing text protocol
messages through `ACK`, `STATE`, and `ERR` parsing.
