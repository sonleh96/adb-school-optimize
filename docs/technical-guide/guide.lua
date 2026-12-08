-- One numbering for both outputs of the technical guide, and the parts pandoc leaves to the page or the document.
--
-- In the chapters:
--   # Heading {#sec-x}     ![Caption](figures/a.png){#fig:x alt="..."}     Table: Caption {#tbl:x}
-- A reference is a link to the id. `[](#tbl:x)`, `@tbl:x` and `[@tbl:x]` get the words "Table 3"; a link that already
-- says "Table 3" must match the number the table gets, or the build stops.

local latex = FORMAT:match("latex") ~= nil
local str = pandoc.utils.stringify
local targets = {}   -- id -> { word = "Table", number = "3" }
local problems = {}
local figures = {}
local LATEX_LINE = 100 -- characters of \small text that fit the measure

local function problem(text) problems[#problems + 1] = text end
local function register(id, word, number)
  if id == "" then return end
  if targets[id] then problem("the id #" .. id .. " is used twice") end
  targets[id] = { word = word, number = number }
end
local function raw(text) return pandoc.RawBlock("html", text) end
local function esc(text)
  return (text:gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"):gsub('"', "&quot;"))
end

-- 1. Headings, tables and figures get their numbers in reading order ---------------------------------

local levels = { 0, 0, 0, 0, 0, 0 }
local function number_header(h)
  if h.classes:includes("unnumbered") then register(h.identifier, "", str(h.content)) return nil end
  levels[h.level] = levels[h.level] + 1
  for i = h.level + 1, 6 do levels[i] = 0 end
  local parts = {}
  for i = 1, h.level do parts[i] = tostring(levels[i]) end
  local number = table.concat(parts, ".")
  if h.level > 1 and levels[h.level - 1] == 0 then problem("heading skips a level: " .. str(h.content)) end
  register(h.identifier, "Section", number)
  h.attributes["number"] = number
  return h
end

local tables = 0
local function number_table(t)
  if #t.caption.long == 0 then return nil end
  tables = tables + 1
  register(t.identifier, "Table", tostring(tables))
  t.attributes["number"] = tostring(tables)
  return t
end

local figure_count = 0
local function number_figure(f)
  figure_count = figure_count + 1
  local image
  f.content:walk({ Image = function(img) image = image or img end })
  if not image then problem("figure " .. figure_count .. " holds no picture") return nil end
  if f.identifier == "" then f.identifier = image.identifier end
  image.identifier = ""
  register(f.identifier, "Figure", tostring(figure_count))
  f.attributes["number"] = tostring(figure_count)
  return f
end

-- 2. References --------------------------------------------------------------------------------------------------

local function words_for(id)
  local to = targets[id]
  if not to then problem("a reference leads nowhere: #" .. id) return "?" end
  return to.word == "" and to.number or (to.word .. "\u{a0}" .. to.number)
end

local function link(l)
  if l.target:sub(1, 1) ~= "#" then return nil end
  local id = l.target:sub(2)
  local words = words_for(id)
  local said = str(l.content):gsub("\u{a0}", " ")
  if said == "" then
    l.content = { pandoc.Str(words) }
  else
    local word, number = said:match("^(%a+) ([%d%.]+)$")
    local to = targets[id]
    if word and to and to.word ~= "" and number ~= to.number then
      problem('a link says "' .. said .. '" but leads to ' .. words)
    end
  end
  return l
end

local function cite(c)
  local out = pandoc.Inlines({})
  for i, citation in ipairs(c.citations) do
    if i > 1 then out:extend({ pandoc.Str(i == #c.citations and " and" or ","), pandoc.Space() }) end
    out:insert(pandoc.Link(words_for(citation.id), "#" .. citation.id))
  end
  return out
end

-- 3. Output ------------------------------------------------------------------------------------------------------

-- The longest line of each column, and its longest run that cannot break.
local function columns(t)
  local natural, unbroken, total = {}, {}, {}
  for i = 1, #t.colspecs do natural[i], unbroken[i], total[i] = 1, 1, 0 end
  local function rows(list)
    for _, row in ipairs(list) do
      local at = 1
      for _, cell in ipairs(row.cells) do
        local text = str(cell.contents)
        if cell.col_span == 1 then
          local length = utf8.len(text) or #text
          natural[at] = math.max(natural[at], length)
          total[at] = total[at] + length
          for word in text:gmatch("[^%s/_%.%-]+") do unbroken[at] = math.max(unbroken[at], (utf8.len(word) or #word) + 1) end
          -- Code is set in a wider face.
          cell.contents:walk({ Code = function(c)
            natural[at] = math.max(natural[at], 1.1 * #c.text)
            for word in c.text:gmatch("[^/_%.%-:=?&,]+") do unbroken[at] = math.max(unbroken[at], 1.1 * (#word + 1)) end
          end })
        end
        at = at + cell.col_span
      end
    end
  end
  rows(t.head.rows)
  for _, body in ipairs(t.bodies) do rows(body.head) rows(body.body) end
  return natural, unbroken, total
end

-- Widths for a table too wide to set on one line a row: a narrow column keeps its longest line, and the others share
-- what is left by how much text they hold, never less than their longest word.
local function set_widths(t)
  local natural, unbroken, total = columns(t)
  local n = #natural
  local room = LATEX_LINE - 2.6 * (n - 1)
  local sum = 0
  for i = 1, n do sum = sum + natural[i] end
  if sum <= room then
    for i = 1, n do t.colspecs[i] = { t.colspecs[i][1], nil } end
    return t
  end
  local width, open, left = {}, {}, room
  for i = 1, n do open[i] = true end
  local moved = true
  while moved do
    moved = false
    local count = 0
    for i = 1, n do if open[i] then count = count + 1 end end
    for i = 1, n do
      if open[i] and natural[i] + 1 <= left / count then
        width[i], open[i], left, count, moved = natural[i] + 1, false, left - natural[i] - 1, count - 1, true
      end
    end
  end
  local short = true
  while short do
    short = false
    local weight = 0
    for i = 1, n do if open[i] then weight = weight + total[i] ^ 0.7 end end
    for i = 1, n do
      if open[i] then width[i] = left * total[i] ^ 0.7 / weight end
    end
    for i = 1, n do
      if open[i] and width[i] < unbroken[i] + 1 then
        width[i], open[i], short = unbroken[i] + 1, false, true
        left = left - width[i]
        break
      end
    end
  end
  local all = 0
  for i = 1, n do all = all + width[i] end
  for i = 1, n do t.colspecs[i] = { t.colspecs[i][1], width[i] / all * 0.999 } end
  return t
end

-- A short table stays where the text puts it. A longer one floats, so the text fills the page it would have left half
-- empty. One too long to float well may split over two pages.
local SHORT, LONG = 12, 34

-- Starts a new page unless this many lines are left on it.
local function need(lines) return pandoc.RawBlock("latex", "\\Needspace{" .. lines .. "\\baselineskip}") end

-- About how many lines the table takes on the page, so that a short one is not split over two pages.
local function table_lines(t)
  local lines = math.ceil((utf8.len(str(t.caption.long)) or 0) / 95)
  local function rows(list)
    for _, row in ipairs(list) do
      local tallest, at = 1, 1
      for _, cell in ipairs(row.cells) do
        local share = t.colspecs[at] and t.colspecs[at][2]
        if share then
          tallest = math.max(tallest, math.ceil((utf8.len(str(cell.contents)) or 1) / (share * LATEX_LINE)))
        end
        at = at + cell.col_span
      end
      lines = lines + tallest + 0.2
    end
  end
  rows(t.head.rows)
  for _, body in ipairs(t.bodies) do rows(body.head) rows(body.body) end
  return math.ceil(lines)
end

local function table_out(t)
  local number = t.attributes["number"]
  t.attributes["number"] = nil
  if latex then
    t = set_widths(t)
    local lines = table_lines(t)
    t.attributes["lines"] = tostring(lines)
    return lines <= SHORT and { need(lines + 4), t } or lines > LONG and { need(14), t } or t
  end
  local natural = columns(t)
  local sum = 0
  for i = 1, #natural do sum = sum + natural[i] t.colspecs[i] = { t.colspecs[i][1], nil } end
  local id = t.identifier ~= "" and t.identifier or (number and "table-" .. number or "")
  local caption = t.caption.long
  t.identifier = ""
  t.caption = { long = {} }
  if number then t.attributes["aria-labelledby"] = id .. "-caption" end
  -- A phone wraps two columns, and scrolls more than two rather than squeeze them.
  local wide = sum > 64 and #natural > 2
  if wide then t.attributes["data-wide"] = tostring(math.min(#natural, 4)) end
  local scroll = sum > 34 and '<div data-scroll="" tabindex="0" role="group" aria-label="' ..
    (number and "Table " .. number or "Table") .. '">' or '<div data-scroll="">'
  local out = pandoc.Blocks({})
  if number then
    out:insert(raw('<div data-table="" id="' .. esc(id) .. '">'))
    out:insert(pandoc.Div(
      pandoc.Plain(pandoc.Inlines({ pandoc.Strong("Table " .. number .. ":"), pandoc.Space() }) ..
        pandoc.utils.blocks_to_inlines(caption)),
      pandoc.Attr(id .. "-caption", {}, { ["data-caption"] = "" })))
  else
    out:insert(raw('<div data-table="">'))
  end
  out:extend({ raw(scroll), t, raw("</div></div>") })
  return out
end

local options = pandoc.WriterOptions({ html_math_method = "mathml", wrap_text = "none" })

local function figure_out(f)
  local number = f.attributes["number"]
  f.attributes["number"] = nil
  if latex then
    -- LaTeX takes a drawing's PDF, the page its SVG; build.py picks the page's.
    return f:walk({ Image = function(img) img.src = img.src:gsub("%.svg$", ".pdf") return img end })
  end
  local image
  f.content:walk({ Image = function(img) image = image or img end })
  local caption = pandoc.utils.blocks_to_inlines(f.caption.long)
  -- pandoc reads alt="..." as the image's own description, and repeats the caption there when a figure has none.
  local alt = str(image.caption)
  if alt == str(caption) then alt = "" end
  local html = pandoc.write(pandoc.Pandoc({ pandoc.Plain(caption) }), "html5", options)
  return raw("<!--figure:" .. pandoc.json.encode({
    id = f.identifier ~= "" and f.identifier or ("figure-" .. number),
    number = number, src = image.src, alt = alt, caption = html, width = image.attributes["width"],
  }):gsub("%-%-", "-\\u002d") .. "-->")
end

-- An equation on its own line. On the page it gets a box of its own, which the keyboard can reach when the equation is
-- long enough to scroll on a phone.
local function equation(m)
  if m.mathtype ~= "DisplayMath" or latex then return nil end
  -- pandoc's MathML drops the space after \\% in words.
  m.text = m.text:gsub("\\%% ", "\\%%{} ")
  -- A list, not a table by name, whose order changes from one run to the next.
  local attributes = { { "data-math", "" } }
  local width = m.text:gsub("\\%a+", "x"):gsub("[{}%s^_\\]", "")
  if #width > 22 then
    attributes = { { "data-math", "" }, { "tabindex", "0" }, { "role", "group" }, { "aria-label", "Equation" } }
  end
  return pandoc.Span({ m }, pandoc.Attr("", {}, attributes)), false
end

local LATEX_CHARS = {
  ["\\"] = "\\textbackslash{}", ["{"] = "\\{", ["}"] = "\\}", ["$"] = "\\$", ["&"] = "\\&", ["#"] = "\\#",
  ["%"] = "\\%", ["_"] = "\\_", ["^"] = "\\textasciicircum{}", ["~"] = "\\textasciitilde{}",
  ["'"] = "\\textquotesingle{}", ["`"] = "\\textasciigrave{}", ['"'] = "\\textquotedbl{}", ["-"] = "-{}",
}
-- A path or an identifier in running text may break after a slash, a dot, a hyphen, an underscore and the like.
local function code(c)
  if not latex then return nil end
  local out = c.text:gsub("()(.)", function(at, ch)
    local safe = LATEX_CHARS[ch] or ch
    -- The dashes that open an option stay with its name.
    local option = ch == "-" and not c.text:sub(at - 1, at - 1):match("%w")
    return ch:match("[/_%.%-:=?&,]") and not option and safe .. "\\allowbreak{}" or safe
  end)
  return pandoc.RawInline("latex", "\\texttt{" .. out .. "}")
end

local function code_block(c)
  if latex then
    local _, breaks = c.text:gsub("\n", "")
    local block = pandoc.RawBlock("latex", "\\begin{GuideCode}\n" .. c.text .. "\n\\end{GuideCode}")
    return breaks < 12 and { need(breaks + 3), block } or block
  end
  local widest = 0
  for line in (c.text .. "\n"):gmatch("(.-)\n") do widest = math.max(widest, utf8.len(line) or #line) end
  local tab = widest > 34 and ' tabindex="0" role="group" aria-label="Code"' or ""
  return raw('<pre data-scroll=""' .. tab .. "><code>" .. esc(c.text) .. "</code></pre>")
end

local function header_out(h)
  local number = h.attributes["number"]
  h.attributes["number"] = nil
  if latex then return h end
  local title = pandoc.write(pandoc.Pandoc({ pandoc.Plain(h.content) }), "html5", options)
  if h.level == 1 then
    return raw("<!--chapter:" .. pandoc.json.encode({ id = h.identifier, number = number or "", title = str(h.content) })
      :gsub("%-%-", "-\\u002d") .. "-->")
  end
  local tag = "h" .. (h.level + 1)
  return raw("<" .. tag .. ' id="' .. esc(h.identifier) .. '">' ..
    (number and '<span data-number="">' .. number .. "</span> " or "") .. title .. "</" .. tag .. ">")
end

local writer = pandoc.WriterOptions({ wrap_text = "none" })
local function float(t)
  local lines = tonumber(t.attributes["lines"])
  t.attributes["lines"] = nil
  if lines <= SHORT or lines > LONG then return t end
  local tex = pandoc.write(pandoc.Pandoc({ t }), "latex", writer)
  local spec, caption, head, rows = tex:match(
    "\\begin{longtable}%[%]{(.-)}\n(\\caption.-)\\tabularnewline\n(.-)\\endfirsthead.-\\endlastfoot\n(.*)\\end{longtable}")
  if not rows then problem("cannot float a table: " .. tex:sub(1, 200)) return t end
  return pandoc.RawBlock("latex", "\\begin{table}[!htbp]\\centering\\small\n" .. caption .. "\n\\begin{tabular}{" .. spec ..
    "}\n" .. head .. rows .. "\\bottomrule\n\\end{tabular}\n\\end{table}")
end

-- An equation joins the paragraph that leads into it, so that a page never ends between them.
local function join_equations(blocks)
  local out = pandoc.Blocks({})
  for _, block in ipairs(blocks) do
    local before = out[#out]
    if block.t == "Para" and #block.content == 1 and block.content[1].t == "Math" and before and before.t == "Para" then
      before.content:insert(pandoc.SoftBreak())
      before.content:extend(block.content)
      out[#out] = before
    else
      out:insert(block)
    end
  end
  return out
end

-- The room a table or code needs is asked for before its heading and the line that introduces it, so that they go to
-- the new page with it.
local function keep_together(blocks)
  for i = 2, #blocks do
    local at = i
    while at > 1 and blocks[at].t == "RawBlock" and blocks[at].text:match("^\\Needspace") do
      local before = blocks[at - 1]
      local intro = before.t == "Para" and not before.content:find_if(function(x) return x.t == "Math" and x.mathtype == "DisplayMath" end)
        and (str(before):match(":$") or #str(before) < 100)
      if before.t ~= "Header" and not intro then break end
      blocks[at - 1], blocks[at] = need(tonumber(blocks[at].text:match("%d+")) + 3), before
      at = at - 1
    end
  end
  return blocks
end

-- Raw HTML would show in one output only and raw LaTeX in the other, so neither belongs in the chapters.
local function no_raw(el)
  if el.format:match("html") and el.text:match("^%s*<!%-%-.*%-%->%s*$") then return {} end
  problem("raw " .. el.format .. " in the text: " .. el.text:sub(1, 80))
  return nil
end

function Pandoc(doc)
  doc = doc:walk({ RawBlock = no_raw, RawInline = no_raw })
  doc = doc:walk({ Header = number_header })
  doc = doc:walk({ Table = number_table })
  doc = doc:walk({ Figure = number_figure })
  doc = doc:walk({ Link = link, Cite = cite })
  doc = doc:walk({ Table = table_out }) -- before code turns raw, which has no width to measure
  doc = doc:walk({ traverse = "topdown", Math = equation })
  doc = doc:walk({ Code = code })
  doc = doc:walk({ CodeBlock = code_block })
  doc = doc:walk({ Figure = figure_out })
  doc = doc:walk({ Header = header_out })
  if latex then doc.blocks = keep_together(join_equations(doc.blocks):walk({ Table = float })) end
  io.stderr:write(("counts: %d tables, %d figures\n"):format(tables, figure_count))
  if #problems > 0 then error("\n  " .. table.concat(problems, "\n  ") .. "\n", 0) end
  return doc
end
