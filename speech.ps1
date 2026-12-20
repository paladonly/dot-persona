# Synthesize only. We never open a microphone or the default sound device.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$tts = [System.Speech.Synthesis.SpeechSynthesizer]::new()
$format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$ru = @($tts.GetInstalledVoices() | Where-Object {$_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'ru-RU'} | ForEach-Object {$_.VoiceInfo.Name})
if ($ru.Count -eq 0) { throw 'Russian SAPI voice missing' }
try {
    while ($null -ne ($request = [Console]::ReadLine())) {
        $parts = $request.Split('|', 3)
        $stream = [System.IO.MemoryStream]::new()
        try {
            $tts.SelectVoice($ru[[int]$parts[0] % $ru.Count])
            $tts.Rate = [Math]::Max(-4, [Math]::Min(6, [int]$parts[1]))
            $tts.SetOutputToAudioStream($stream, $format)
            $tts.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[2])))
            $tts.SetOutputToNull()
            [Console]::WriteLine([Convert]::ToBase64String($stream.ToArray()))
        } catch { [Console]::Error.WriteLine($_.Exception.Message); [Console]::WriteLine('ERROR') } finally { $stream.Dispose() }
    }
} finally { $tts.Dispose() }
