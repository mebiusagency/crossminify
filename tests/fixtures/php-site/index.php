<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Harbor House</title><link rel="stylesheet" href="styles/house.css"></head>
<body><?php require __DIR__ . '/partials/header.php'; ?>
<?php $messages = json_decode(file_get_contents(__DIR__ . '/data/copy.json'), true); ?>
<main class="houseMain"><h1><?= htmlspecialchars($messages["headingCopy"], ENT_QUOTES, "UTF-8") ?></h1><p><?= htmlspecialchars($messages["bodyCopy"], ENT_QUOTES, "UTF-8") ?></p><a href="contact.php">Contact</a></main>
<?php require __DIR__ . '/partials/footer.php'; ?></body></html>
