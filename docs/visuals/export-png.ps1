param(
  [string]$Source = (Join-Path $PSScriptRoot 'src'),
  [string]$Output = (Join-Path $PSScriptRoot '../../media/readme'),
  [double]$Scale = 2
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
[IO.Directory]::CreateDirectory($Output) | Out-Null
$culture = [Globalization.CultureInfo]::InvariantCulture

function Number($value) {
  return [single]::Parse($value, $culture)
}

function Point($x, $y) {
  return [Drawing.PointF]::new((Number $x), (Number $y))
}

function Brush($fill) {
  return [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($fill))
}

function PlotPath($commands) {
  $vector = [Drawing.Drawing2D.GraphicsPath]::new()
  $tokens = [regex]::Matches($commands, '[MLHVZ]|-?\d+(?:\.\d+)?')
  $x = 0
  $y = 0
  for ($i = 0; $i -lt $tokens.Count; $i++) {
    switch ($tokens[$i].Value) {
      'M' {
        $x = Number $tokens[++$i].Value
        $y = Number $tokens[++$i].Value
        $vector.StartFigure()
      }
      'L' {
        $newX = Number $tokens[++$i].Value
        $newY = Number $tokens[++$i].Value
        $vector.AddLine($x, $y, $newX, $newY)
        $x, $y = $newX, $newY
      }
      'H' {
        $newX = Number $tokens[++$i].Value
        $vector.AddLine($x, $y, $newX, $y)
        $x = $newX
      }
      'V' {
        $newY = Number $tokens[++$i].Value
        $vector.AddLine($x, $y, $x, $newY)
        $y = $newY
      }
      'Z' { $vector.CloseFigure() }
      default { throw "Unsupported vector command $($tokens[$i].Value)" }
    }
  }
  return $vector
}

function PaintShape($graphics, $vector, $item) {
  if ($item.fill -and $item.fill -ne 'none') {
    $brush = Brush $item.fill
    try { $graphics.FillPath($brush, $vector) } finally { $brush.Dispose() }
  }
  if ($item.stroke -and $item.stroke -ne 'none') {
    $stroke = $item.GetAttribute('stroke-width')
    if (-not $stroke) { $stroke = '1' }
    $pen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($item.stroke), (Number $stroke))
    try { $graphics.DrawPath($pen, $vector) } finally { $pen.Dispose() }
  }
}

foreach ($file in Get-ChildItem -LiteralPath $Source -Filter '*.svg' -File) {
  $document = [Xml.XmlDocument]::new()
  $document.PreserveWhitespace = $true
  $document.Load($file.FullName)
  $svg = $document.DocumentElement
  $bitmap = [Drawing.Bitmap]::new([int]([int]$svg.width * $Scale), [int]([int]$svg.height * $Scale))
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  $format = [Drawing.StringFormat]::GenericTypographic
  $format.FormatFlags = $format.FormatFlags -bor [Drawing.StringFormatFlags]::MeasureTrailingSpaces
  try {
    $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $graphics.ScaleTransform($Scale, $Scale)
    foreach ($item in $svg.ChildNodes) {
      if ($item.NodeType -ne [Xml.XmlNodeType]::Element -or $item.LocalName -in 'title', 'desc') { continue }
      if ($item.LocalName -eq 'text') {
        $style = if ($item.GetAttribute('font-weight') -eq '700') { [Drawing.FontStyle]::Bold } else { [Drawing.FontStyle]::Regular }
        $font = [Drawing.Font]::new($item.GetAttribute('font-family'), (Number $item.GetAttribute('font-size')), $style, [Drawing.GraphicsUnit]::Pixel)
        $brush = Brush $item.fill
        try {
          $fontAscent = $font.Size * $font.FontFamily.GetCellAscent($style) / $font.FontFamily.GetEmHeight($style)
          $bounds = $graphics.MeasureString($item.InnerText, $font, 8192, $format)
          $x = Number $item.x
          switch ($item.GetAttribute('text-anchor')) {
            'middle' { $x -= $bounds.Width / 2 }
            'end' { $x -= $bounds.Width }
          }
          if ($x -lt 12 -or $x + $bounds.Width -gt ([int]$svg.width - 12)) {
            throw "$($file.Name) text exceeds safe margin: $($item.InnerText)"
          }
          $graphics.DrawString($item.InnerText, $font, $brush, [single]$x, [single]((Number $item.y) - $fontAscent), $format)
        } finally {
          $brush.Dispose()
          $font.Dispose()
        }
        continue
      }

      $vector = [Drawing.Drawing2D.GraphicsPath]::new()
      try {
        switch ($item.LocalName) {
          'line' { $vector.AddLine((Point $item.x1 $item.y1), (Point $item.x2 $item.y2)) }
          'circle' {
            $r = Number $item.r
            $vector.AddEllipse((Number $item.cx) - $r, (Number $item.cy) - $r, 2 * $r, 2 * $r)
          }
          'polygon' {
            $points = foreach ($pair in $item.points -split ' ') { $xy = $pair -split ','; Point $xy[0] $xy[1] }
            $vector.AddPolygon([Drawing.PointF[]]$points)
          }
          'path' {
            $vector.Dispose()
            $vector = PlotPath $item.d
          }
          'rect' {
            $x = Number $item.x; $y = Number $item.y; $w = Number $item.width; $h = Number $item.height
            $d = 2 * (Number $item.rx)
            if ($d -le 0) {
              $vector.AddRectangle([Drawing.RectangleF]::new($x, $y, $w, $h))
            } else {
              $vector.AddArc($x, $y, $d, $d, 180, 90)
              $vector.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
              $vector.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
              $vector.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
              $vector.CloseFigure()
            }
          }
          default { throw "Unsupported vector element $($item.LocalName)" }
        }
        PaintShape $graphics $vector $item
      } finally { $vector.Dispose() }
    }
    $target = Join-Path $Output ($file.BaseName + '.png')
    $bitmap.Save($target, [Drawing.Imaging.ImageFormat]::Png)
    Write-Output (Get-Item -LiteralPath $target)
  } finally {
    $format.Dispose()
    $graphics.Dispose()
    $bitmap.Dispose()
  }
}
