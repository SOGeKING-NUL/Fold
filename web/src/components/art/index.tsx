import type { CSSProperties } from "react";
import type { ItemId } from "../landing/items";
import {
  AMBER, Brush, CREAM, INK, LEAF, Line, MUSTARD, P, PERI, Patch, Shape, Shine, Sticker, Svg, TOMATO, WHITE, shade, tint,
} from "./kit";

export { ArtDefs } from "./kit";
export { BrushBlock, Waves } from "./scenery";

export function Ticket(props: P) {
  const back = "M-136-60C-60-66 30-57 112-63L132-45 112-30 134-12 114 5 136 22 116 40 130 58C50 66-50 57-133 63L-138 22C-116 18-115-18-140-22Z";
  const front = "M-140-64C-62-70 40-61 134-68L139-25C114-22 114 20 141 24L137 63C52 69-42 59-136 68L-143 25C-119 21-117-21-145-25Z";
  return (
    <Svg {...props}>
      <g className="part-ticket-back" transform="translate(196 140) rotate(-17)">
        <Sticker d={back} />
        <Shape d={back} fill={TOMATO} />
        <Patch d="M-126 30C-60 38 40 30 108 36L120 54C40 60-50 52-126 56Z" fill={shade(TOMATO, 22)} />
        <Brush d="M-120-8C-60-14 0-2 60-10M-110 10C-60 4 10 16 80 6" />
        <Line d="M-112 46l12-13M-98 50l12-13M-84 51l11-12" w={3} />
        <Line d="M-98-38C-40-41 20-35 80-39M-96-18C-60-20-30-17 4-18" color={CREAM} w={6} />
      </g>
      <g className="part-ticket-front" transform="translate(202 248) rotate(9)">
        <Sticker d={front} />
        <Shape d={front} fill={MUSTARD} />
        <Patch d="M-132 34C-90 46-50 30 0 42C40 50 90 38 130 44L129 58C50 64-44 54-131 61Z" fill={AMBER} />
        <Brush d="M-120-22C-90-30-70-20-64-22M-122 8C-90 2-80 14-68 10M-6 30C20 26 34 34 48 28M0-44C20-48 34-40 48-44" />
        <path d="M62-56C58-20 66 20 60 56" stroke={INK} strokeWidth={5} strokeDasharray="5 13" />
        <g className="part-star">
          <Shape d="M-38-46L-25-17 8-14-17 8-9 41-37 22-66 40-58 7-83-15-51-18Z" fill={CREAM} w={7} />
          <Patch d="M-37-30L-29-10-8-8-24 6-19 28-37 14Z" fill={shade(CREAM, 14)} />
        </g>
        <Line d="M82-38L83 34M94-36L95 34M112-35L113 33M122-36L122 32" />
        <Line d="M102-36L103 33" w={8} />
        <Line d="M-122 46l12-13M-108 50l12-13M-94 52l11-12M20 50l12-13M34 52l12-13" w={3} />
        <Shine d="M-125-50C-105-55-85-52-68-54M-126-36L-125-30" />
      </g>
    </Svg>
  );
}

export function Bulb(props: P) {
  const glass = "M203 62C139 58 97 107 103 165C107 209 150 232 157 273C184 281 221 280 247 271C250 232 297 209 301 162C308 102 264 65 203 62Z";
  const base = "M156 274C186 283 220 282 249 272L246 292C254 298 253 310 243 314C251 322 247 334 236 336C230 352 219 358 203 359C185 359 173 352 168 338C155 336 152 325 161 317C150 311 149 299 159 294Z";
  return (
    <Svg {...props}>
      <Sticker d={`${glass}${base}`} />
      <Shape d={glass} fill={tint(MUSTARD, 30)} />
      <Patch d="M266 96C293 126 297 171 274 204C258 224 244 242 241 265L222 268C226 232 262 208 268 168C273 139 269 116 256 96Z" fill={MUSTARD} />
      <Brush d="M122 140C118 176 140 214 156 232M148 118C136 146 136 170 142 190" w={8} />
      <Line d="M272 190l13 9M266 206l14 10M258 220l12 9" w={3} />
      <Line d="M180 270C181 238 176 214 166 182M224 270C222 238 228 212 238 180" w={6} />
      <path
        className="part-filament"
        d="M166 182C160 158 185 152 187 172C189 190 172 188 177 172C185 148 208 154 207 172C206 190 190 186 196 170C206 148 228 156 224 174C221 190 207 180 217 166C223 158 236 164 238 180"
        stroke={TOMATO}
        strokeWidth={7}
      />
      <Shine d="M134 165C131 130 150 104 176 92M137 188L139 194" w={11} />
      <Shape d={base} fill={PERI} />
      <Patch d="M222 282L243 279 240 292 245 302 236 312 241 322 230 330C224 346 217 352 208 353C220 334 224 310 222 282Z" fill={shade(PERI, 25)} />
      <Line d="M159 295C188 305 217 303 245 293M161 317C190 327 216 325 242 314" w={6} />
      <Shine d="M172 285L173 291M173 307L175 313M178 330L181 336" w={5} />
      <g className="part-rays" stroke={MUSTARD} strokeWidth={12}>
        <path d="M76 160L42 157M96 87L69 64M200 36L201 14M307 83L334 61M329 155L362 151M91 232L65 248M312 229L339 245" />
      </g>
    </Svg>
  );
}

export function Medicine(props: P) {
  const strip = "M64 74C130 66 232 70 290 64C304 63 312 71 313 84C318 150 310 230 316 296C317 310 309 318 296 319C230 324 140 318 82 325C68 326 59 318 59 305C54 230 60 150 52 90C51 80 55 75 64 74Z";
  const full = "M-34-19C-12-27 16-25 32-18C46-10 45 14 31 21C10 29-18 28-33 20C-47 11-47-11-34-19Z";
  const capsule = "M-50-22C-20-28 22-26 48-23C74-18 74 19 49 23C20 28-22 27-49 23C-76 18-75-18-50-22Z";
  return (
    <Svg {...props}>
      <g transform="rotate(-13 190 195) translate(-8 -6)">
        <Sticker d={strip} />
        <Shape d={strip} fill={tint("var(--cream-soft)", 35)} />
        <Patch d="M70 292C150 300 230 288 304 296L304 308C230 314 140 308 76 314Z" fill="var(--cream-soft)" />
        <Brush d="M80 150C150 140 220 156 300 138M76 232C150 220 230 242 304 222" w={14} />
        <Line d="M186 84C183 150 190 230 186 308" w={3} />
        {[[126, 122], [243, 118], [128, 196], [245, 192], [130, 270]].map(([x, y]) => (
          <g key={`${x}-${y}`} transform={`translate(${x} ${y}) rotate(-4)`}>
            <Shape d={full} fill={TOMATO} w={7} />
            <Patch d="M-33 6C-10 18 16 18 34 6C36 14 32 19 28 20C8 27-16 26-31 19Z" fill={shade(TOMATO, 24)} />
            <Shine d="M-25-9C-13-16 2-16 12-14" w={6} />
          </g>
        ))}
        <g transform="translate(247 268)">
          <path d={full} fill={shade("var(--cream-soft)", 28)} stroke={INK} strokeWidth={5} />
          <Shape d="M-30-8L-12-2-20-20 2-7 14-24 16-5 36-10 22 6 36 18 12 14 6 28-4 12-26 22-16 6Z" fill={WHITE} w={4} />
        </g>
        <Line d="M76 100l10-12M80 116l16-19M285 294l12-14M276 300l8-10" w={3} />
        <Shine d="M70 130C68 170 72 215 70 250" w={8} />
      </g>
      <g className="part-pill" transform="translate(304 326) rotate(-32)">
        <Sticker d={capsule} />
        <Shape d={capsule} fill={CREAM} />
        <Patch d="M2-22C20-23 36-22 48-19C68-15 68 15 48 19C32 22 16 23 0 23Z" fill={TOMATO} />
        <Line d="M1-24C-2-8 3 8 0 24" w={6} />
        <Shine d="M-52-10C-40-15-26-15-16-14" />
      </g>
      <g className="part-pill" transform="translate(336 248) rotate(18)">
        <Sticker d={full} />
        <Shape d={full} fill={MUSTARD} />
        <Line d="M-2-22C1-6-4 8 0 24" w={5} />
        <Shine d="M-27-7C-21-13-15-15-9-15" w={6} />
      </g>
    </Svg>
  );
}

export function Samosa(props: P) {
  const body = "M38 294C44 244 112 134 164 72C176 58 196 60 206 76C232 136 318 206 330 270C336 294 320 302 301 305C230 320 132 328 58 316C40 313 36 308 38 294Z";
  const bowl = "M230 292C232 340 256 364 301 364C345 363 372 338 372 290C340 312 262 314 230 292Z";
  const rim = "M230 292C231 274 262 264 303 264C344 264 373 275 372 290C371 306 340 316 300 316C259 316 229 307 230 292Z";
  const leaf = "M88 196C50 190 26 164 24 126C62 128 92 148 104 180Z";
  return (
    <Svg {...props}>
      <Sticker d={`${leaf}${body}${rim}${bowl}`} />
      <Line d="M262 250C286 196 306 160 338 118" color={AMBER} w={5} />
      <path d="M292 190C274 184 270 164 274 152C290 160 296 174 292 190ZM298 180C312 184 332 176 340 164C322 158 306 164 298 180ZM312 156C298 146 298 128 304 118C316 128 318 142 312 156ZM318 148C332 152 348 144 356 132C340 128 326 134 318 148ZM336 122C330 108 336 94 346 86C352 100 348 114 336 122Z" fill={MUSTARD} stroke={AMBER} strokeWidth={3} />
      <Shape d={leaf} fill={LEAF} w={6} />
      <Line d="M36 138C58 156 76 170 92 188M50 150L51 164M64 160L78 162" w={3} />
      <Shape d={body} fill={`color-mix(in oklab, ${MUSTARD}, ${TOMATO} 10%)`} />
      <Patch d="M186 74C232 130 296 208 322 262C334 290 320 298 300 300C272 306 248 308 228 308C254 250 236 150 186 74Z" fill={AMBER} />
      <Patch d="M44 292C90 272 140 294 232 280C270 276 300 282 326 272C330 292 318 300 300 304C220 320 130 326 58 314C44 312 38 302 44 292Z" fill={`color-mix(in oklab, ${MUSTARD}, ${TOMATO} 52%)`} />
      <Brush d="M96 256C120 210 150 160 176 130M120 262C140 228 168 190 192 168M200 262C206 232 204 196 196 172" color={tint(MUSTARD, 55)} w={10} />
      <Brush d="M262 204C282 232 298 252 306 270M244 222C254 248 256 266 252 284" color={TOMATO} w={8} />
      <Line d="M188 72C226 128 250 214 228 308" w={5} />
      <Line d="M54 294q14-12 22 4q15-13 22 3q15-13 23 2q15-13 23 1q15-13 23 0q15-13 23-1q15-13 23-2q14-13 21-4q14-13 22-6q11-12 19-10" w={4} />
      <Line d="M68 299l-3 12M90 301l-3 13M113 303l-3 14M136 304l-2 14M159 303l-2 14M182 301l-1 14M205 300v13M228 298l1 12" w={3} />
      <Line d="M236 268l14-9M238 284l18-12M252 290l14-10M306 268l8 10M100 236l8-6M72 276l12-9" w={3} />
      <Line d="M82 262l13-10M90 274l17-13M104 281l14-10M118 284l8-6M276 250l9 14M286 244l12 18M294 238l8 13M150 150l-5 9M140 172l-3 6" w={3} />
      <Shine d="M84 232C105 190 130 150 162 114" w={9} />
      {[[126, 212, 11], [160, 178, 8], [148, 244, 6], [190, 226, 9], [112, 246, 5], [180, 140, 6], [206, 262, 7], [170, 260, 4]].map(([cx, cy, r]) => (
        <g key={cx}>
          <circle cx={cx + 1.5} cy={cy + 1.5} r={r} fill={AMBER} />
          <circle cx={cx - 1} cy={cy - 1} r={r * 0.7} fill={tint(MUSTARD, 60)} />
        </g>
      ))}
      <Shape d={bowl} fill={PERI} />
      <Patch d="M350 308C345 340 328 354 303 358C340 362 366 340 367 302Z" fill={shade(PERI, 26)} />
      <Shine d="M246 322C251 338 261 348 273 352" />
      <Line d="M290 344l8-12M305 346l8-12M320 343l7-11" color={CREAM} w={5} />
      <Shape d={rim} fill={CREAM} />
      <Shape d="M246 291C252 280 274 276 303 276C334 276 356 282 356 291C346 302 326 305 300 305C272 305 253 300 246 291Z" fill={LEAF} w={5} />
      <Patch d="M262 294C280 284 312 300 342 291C324 302 280 303 262 294Z" fill={shade(LEAF, 28)} />
      <Shine d="M274 286C284 283 294 283 302 284" w={5} />
    </Svg>
  );
}

const RUPEE = "M2 2C14 0 26 3 38 1M2 17C14 16 26 19 37 16M4 2C24-1 31 12 23 23C18 31 10 32 3 32L30 62";

export function Phone(props: P) {
  const body = "M122 34C170 28 232 34 278 30C299 29 310 40 311 60C316 150 306 260 312 340C313 360 302 371 283 372C232 376 170 368 120 374C100 375 89 364 89 345C85 260 94 150 88 62C87 45 100 36 122 34Z";
  const tick = "M201 87C232 86 256 109 255 140C255 170 232 192 200 192C169 193 146 171 146 141C146 111 170 88 201 87Z";
  return (
    <Svg {...props}>
      <g transform="rotate(6 200 200)">
        <Sticker d={body} />
        <Shape d={body} fill={PERI} w={9} />
        <Patch d="M290 48C302 52 303 62 303 74C306 170 298 260 303 344C303 356 296 362 286 364C296 250 290 150 290 48Z" fill={shade(PERI, 28)} />
        <Shape d="M113 61C160 57 236 62 286 58C290 150 283 250 288 334C236 338 164 332 113 337C110 250 117 150 113 61Z" fill={CREAM} w={6} />
        <Line d="M178 46C192 45 206 47 222 45M172 355C192 353 210 357 232 354" w={6} />
        <Brush d="M126 100C128 160 124 230 126 300M268 180C266 230 270 270 268 320" color={shade(CREAM, 16)} w={10} />
        <Brush d="M102 130L102 320M298 90L298 200" w={6} />
        <g className="part-tick">
          <Shape d={tick} fill={LEAF} w={7} />
          <Patch d="M248 132C253 165 232 186 201 187C185 187 172 182 164 174C200 184 244 170 248 132Z" fill={shade(LEAF, 22)} />
          <path d="M172 141L193 164C205 141 217 126 234 114" stroke={WHITE} strokeWidth={16} />
          <Line d="M127 100l-9-12M121 140l-13 1M274 98l9-12M279 139l13-1" color={MUSTARD} w={7} />
        </g>
        <g transform="translate(139 213)" stroke={INK} strokeWidth={10}>
          <path d={RUPEE} />
          <path d="M74 1C59 0 56 12 61 22C68 32 87 30 90 46C93 68 55 68 57 47C58 31 84 32 87 18C90 6 84 1 74 1Z" />
          <path d="M128 2L104 3 101 27C116 19 132 27 131 43C130 64 108 68 98 55" />
        </g>
        <Line d="M145 298C176 295 216 301 255 297M166 316C186 314 206 318 232 315" color="var(--cream-soft)" w={8} />
        <Shine d="M100 90C98 130 101 170 100 200" />
      </g>
    </Svg>
  );
}

export function Mic(props: P) {
  const head = "M200 34C246 32 268 66 267 108C270 140 268 170 266 184C262 224 236 245 199 245C162 246 137 222 134 185C130 150 134 130 133 104C133 64 157 35 200 34Z";
  const yoke = "M106 160C105 176 108 190 112 202C126 248 158 268 186 273L185 322C160 324 138 330 130 342C124 356 128 368 140 370C180 376 232 374 264 368C276 362 274 344 262 337C248 328 232 323 214 322L214 273C246 267 278 243 289 201C293 188 295 176 294 160L270 160C271 214 240 248 200 249C159 249 130 214 130 160Z";
  return (
    <Svg {...props}>
      <Sticker d={`${head}${yoke}`} />
      <Shape d={yoke} fill={MUSTARD} />
      <Patch d="M279 190C270 236 240 260 207 266L208 320C222 322 244 328 258 340C268 350 264 360 254 364C268 362 270 346 258 340C244 330 228 327 209 326L209 268C246 262 274 232 279 190Z" fill={AMBER} />
      <Shine d="M119 172C122 204 138 230 160 244M145 355C150 344 164 338 176 336" />
      <Shape d={head} fill={TOMATO} w={9} />
      <Patch d="M238 48C256 64 261 86 260 108L258 186C255 216 234 236 204 238C226 224 238 205 239 180C241 130 244 90 238 48Z" fill={shade(TOMATO, 24)} />
      <Line d="M137 86C172 92 224 92 263 85M134 116C176 123 226 122 266 114M135 146C172 152 224 153 266 145M166 48C160 80 162 120 162 162M200 37C202 80 198 120 200 162M234 47C241 80 238 120 238 162" w={4} />
      <Shape d="M132 164C170 174 232 173 269 162L267 189C230 200 170 201 134 190Z" fill={CREAM} w={7} />
      <Brush d="M146 204C160 228 176 236 190 238M150 100C146 130 148 160 152 180" w={7} />
      <Line d="M168 210l1 16M186 214l1 18M214 214l-1 18M232 209l-1 16" w={5} />
      <Shine d="M153 100C153 82 162 66 176 58M151 122L152 130" w={10} />
      <g className="part-arc" stroke={PERI} strokeWidth={13}>
        <path d="M309 80C325 100 327 125 314 146" />
        <path d="M91 80C75 100 73 125 86 146" />
      </g>
      <g className="part-arc" stroke={PERI} strokeWidth={13}>
        <path d="M341 56C368 90 370 135 345 171" />
        <path d="M59 56C32 90 30 135 55 171" />
      </g>
    </Svg>
  );
}

export function Coin(props: P) {
  const face = "M188 46C270 40 338 108 340 192C343 279 275 349 192 350C108 353 43 285 43 201C40 117 106 50 188 46Z";
  const edge = "M214 47C296 50 360 115 362 196C364 281 298 350 214 351L190 350 188 46Z";
  return (
    <Svg {...props}>
      <Sticker d={`${edge}${face}`} />
      <Shape d={edge} fill={AMBER} />
      <Line d="M270 61l14-4M306 89l17-4M330 123l19-3M340 161l17-1M343 200h14M338 240l14 4M323 276l14 6M298 307l13 8M262 331l10 10" w={5} />
      <Shape d={face} fill={MUSTARD} w={9} />
      <Patch d="M306 110C350 180 328 280 252 322C200 348 130 340 92 304C150 330 232 318 276 272C318 228 326 165 306 110Z" fill={AMBER} />
      <Shape d="M190 82C253 78 304 130 305 194C308 260 256 313 192 314C128 317 79 265 79 201C76 137 126 86 190 82Z" w={5} />
      <Brush d="M100 150C118 112 150 98 184 96M232 290C262 274 282 246 290 214M96 222C100 246 110 262 126 278" w={8} />
      <g transform="translate(137 118) scale(2.6)">
        <path d={RUPEE} stroke={INK} strokeWidth={11} />
        <path d={RUPEE} stroke={CREAM} strokeWidth={5.5} />
      </g>
      <Line d="M103 250l16-12M112 265l18-14M126 276l13-10" w={4} />
      <Shine d="M66 176C74 128 110 86 154 70M62 200L62 210" w={11} />
    </Svg>
  );
}

/** A bank card: credit accounts and EMIs. */
export function BankCard(props: P) {
  const body = "M62 112C140 102 262 106 338 110C352 112 360 120 361 136C364 184 360 236 358 274C356 290 348 298 334 299C250 304 142 302 66 298C50 297 42 289 41 274C38 224 38 184 42 134C44 120 50 113 62 112Z";
  return (
    <Svg {...props}>
      <g transform="rotate(-9 200 200)">
        <Sticker d={body} />
        <Shape d={body} fill={PERI} w={9} />
        <Patch d="M352 200C356 240 352 270 350 280C346 291 338 293 326 293C240 298 150 296 72 292C160 284 330 290 352 200Z" fill={shade(PERI, 28)} />
        <Shape d="M41 150C150 143 260 147 361 148L361 184C260 180 150 180 40 186Z" fill={shade(PERI, 70)} w={6} />
        <Shape d="M78 212C94 208 114 209 130 212L131 254C114 258 94 257 78 254Z" fill={MUSTARD} w={6} />
        <Line d="M79 233L130 232M104 211L105 255" w={4} />
        <Line d="M160 236C172 234 182 236 194 234M212 235C224 233 234 235 246 233M264 234C276 232 286 234 298 232" color={CREAM} w={9} />
        <Line d="M80 278C110 275 150 278 186 275" color={CREAM} w={7} />
        <Brush d="M60 128C130 120 230 124 330 126" w={7} />
        <Shine d="M56 204C54 224 55 244 58 264" />
      </g>
    </Svg>
  );
}

/** A passbook: bank accounts and studies. */
export function Book(props: P) {
  const cover = "M96 50C160 42 236 44 300 48C312 50 318 58 318 70C322 150 318 236 316 304C314 316 308 322 296 323C230 328 160 328 98 324C84 322 78 314 78 302C74 228 76 146 80 70C81 57 86 51 96 50Z";
  const pages = "M88 306C160 322 240 320 312 308L320 78C336 80 344 88 345 102C348 184 345 266 341 328C339 342 331 349 318 350C250 356 180 355 114 350C96 348 86 330 88 306Z";
  return (
    <Svg {...props}>
      <g transform="rotate(7 200 200)">
        <Sticker d={`${pages}${cover}`} />
        <Shape d={pages} fill={CREAM} />
        <Line d="M112 336C180 344 260 342 326 334M333 110C336 180 333 260 330 322" w={3} />
        <Shape d={cover} fill={LEAF} w={8} />
        <Patch d="M304 56C311 130 309 230 304 312C240 320 170 320 122 316C200 308 290 300 296 220C300 160 300 100 304 56Z" fill={shade(LEAF, 24)} />
        <Line d="M114 50C109 130 110 240 114 323" w={6} />
        <Shape d="M148 100C190 94 240 96 282 100L282 178C240 182 190 181 148 178Z" fill={CREAM} w={6} />
        <Line d="M168 126C200 122 230 125 262 123M168 150C190 147 214 150 236 148" w={7} />
        <Brush d="M136 210C134 250 138 280 140 304M200 216C196 250 200 280 198 306" w={8} />
        <Shine d="M94 80C91 130 92 180 94 226" w={7} />
      </g>
    </Svg>
  );
}

const SVG_ART = { ticket: Ticket, bulb: Bulb, medicine: Medicine, samosa: Samosa };

export function Sprite({ name, className, style }: { name: ItemId; className?: string; style?: CSSProperties }) {
  const box: CSSProperties = { aspectRatio: "1", objectFit: "contain", ...style };
  if (name === "chai" || name === "auto" || name === "shoe") {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/art/${name}.webp`} alt="" draggable={false} className={className} style={box} />;
  }
  const Art = SVG_ART[name];
  return <Art className={className} style={box} />;
}
